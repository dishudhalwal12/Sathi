"""Application settings for the Saathi backend.

Configuration is environment-first: every value can be overridden with an
environment variable, and a repo-root ``.env`` file is loaded automatically by
pydantic-settings. Paths default to the workspace-local ``.models`` / ``.cache``
directories so the backend stays self-contained.
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app import __version__

# apps/backend/app/core/config.py -> app -> apps/backend -> repository root
APP_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = APP_DIR.parent
# Repo layout is apps/backend/app/... locally, but the Docker image flattens the
# backend to /app. Never assume a grandparent exists.
REPO_ROOT = BACKEND_DIR.parents[1] if len(BACKEND_DIR.parents) > 1 else BACKEND_DIR

DEFAULT_DATA_DIR = REPO_ROOT / ".cache" / "saathi"
DEFAULT_HF_HOME = REPO_ROOT / ".models" / "huggingface"
DEFAULT_KOKORO_DIR = REPO_ROOT / ".models" / "kokoro"

# Point the Hugging Face libraries at the in-repo cache *before* they are
# imported (they snapshot these variables at import time). This keeps STT
# working even when the process was not started through scripts/dev-env.sh.
os.environ.setdefault("HF_HOME", str(DEFAULT_HF_HOME))
os.environ.setdefault("HF_HUB_CACHE", str(DEFAULT_HF_HOME / "hub"))


def resolve_path(value: str | Path | None, default: Path) -> Path:
    """Resolve ``value`` relative to the repo root, falling back to ``default``."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return default
    path = Path(value).expanduser()
    if not path.is_absolute():
        path = REPO_ROOT / path
    return path.resolve()


_POSTGRES_SCHEMES = ("postgres://", "postgresql://")


def normalise_database_url(url: str) -> str:
    """Return a driver-qualified async URL for SQLAlchemy.

    Handles the three shapes people actually paste into ``DATABASE_URL``:
    ``postgres://`` (Heroku-style snippets), ``postgresql://`` (psql, Supabase
    docs) and ``sqlite:///``. An already-qualified URL is returned untouched.
    """
    value = (url or "").strip()
    if not value:
        return value
    for scheme in _POSTGRES_SCHEMES:
        if value.startswith(scheme):
            return f"postgresql+asyncpg://{value.split('://', 1)[1]}"
    if value.startswith("sqlite://") and not value.startswith("sqlite+aiosqlite://"):
        return value.replace("sqlite://", "sqlite+aiosqlite://", 1)
    return value


class Settings(BaseSettings):
    """Typed, validated runtime configuration."""

    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # --- Application -------------------------------------------------------
    app_name: str = "Saathi"
    app_version: str = __version__
    environment: Literal["development", "staging", "production"] = "development"
    debug: bool = False
    log_level: str = "INFO"
    api_prefix: str = "/api"
    # API_HOST / API_PORT are accepted for docker-compose parity.
    host: str = Field(default="0.0.0.0", validation_alias=AliasChoices("HOST", "API_HOST"))
    port: int = Field(
        default=8000, ge=1, le=65535, validation_alias=AliasChoices("PORT", "API_PORT")
    )
    cors_origins: str = (
        "http://localhost:3000,http://127.0.0.1:3000,"
        "http://localhost:3011,http://127.0.0.1:3011,"
        "http://localhost:5173,http://127.0.0.1:5173"
    )
    warm_models: bool = True
    #: Signs short-lived voice-socket tickets. Override in any shared deployment.
    session_secret: str = "dev-insecure-session-secret-change-me"

    # --- Storage -----------------------------------------------------------
    #: Async SQLAlchemy URL. Defaults to a SQLite file inside the repo cache.
    #: Supabase: postgresql+asyncpg://postgres.<ref>:<pwd>@aws-0-<region>.pooler.supabase.com:6543/postgres
    database_url: str | None = None
    db_pool_size: int = Field(default=5, ge=1, le=50)
    db_max_overflow: int = Field(default=5, ge=0, le=50)
    #: asyncpg prepared-statement cache size. Unset = auto (off for poolers on :6543).
    db_statement_cache_size: int | None = Field(default=None, ge=0)
    #: asyncpg SSL mode. Unset = require for remote hosts, off for local/unix.
    db_ssl: Literal["require", "prefer", "disable"] | None = None

    # --- Hackathon switches --------------------------------------------------
    #: True on judge/demo deployments; real doctor auth is out of PRD scope.
    demo_mode: bool = True
    enable_demo_login: bool = True

    # --- LLM (OpenAI-compatible: OpenCode Go preferred, OpenRouter fallback) --
    llm_provider: Literal["auto", "opencode", "openrouter"] = "auto"
    opencode_api_key: str | None = None
    opencode_base_url: str = "https://opencode.ai/inference/go/openai/v1"
    opencode_model: str = "deepseek-v4.1-flash"
    opencode_user_agent: str = "saathi-backend/1.0"
    llm_reasoning_effort: Literal["minimal", "low", "medium", "high"] | None = "low"
    clinic_llm_max_tokens: int = Field(default=1200, ge=128, le=8192)
    openrouter_api_key: str | None = None
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_site_url: str = "http://localhost:3000"
    openrouter_app_name: str = "Saathi"
    # OPENROUTER_MODEL is accepted for docker-compose parity.
    llm_model: str = Field(
        default="openai/gpt-4o-mini",
        validation_alias=AliasChoices("LLM_MODEL", "OPENROUTER_MODEL"),
    )
    llm_temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    llm_max_tokens: int = Field(default=400, ge=32, le=8192)
    llm_timeout_s: float = Field(default=60.0, ge=5.0, le=300.0)
    llm_history_messages: int = Field(default=20, ge=2, le=100)

    # --- Speech-to-text (faster-whisper + Silero VAD) ----------------------
    stt_model: str = "small"
    stt_device: str = "cpu"
    stt_compute_type: str = "int8"
    stt_beam_size: int = Field(default=5, ge=1, le=10)
    stt_cpu_threads: int = Field(default=0, ge=0)
    stt_max_audio_mb: int = Field(default=25, ge=1, le=100)

    # --- Text-to-speech ----------------------------------------------------
    #: ``auto`` picks Sarvam when a key is present, then Edge, then Kokoro.
    tts_engine: Literal["kokoro", "sarvam", "edge", "auto", "veena"] = "kokoro"
    kokoro_model_dir: str | None = None
    kokoro_model_path: str | None = None
    kokoro_voices_path: str | None = None
    tts_default_voice: str = "hf_alpha"

    # Sarvam Bulbul V4 Flash: the strongest Indian-English / Hinglish voice
    # available, with sub-250 ms time-to-first-audio on their streaming stack.
    sarvam_api_key: str | None = None
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_model: str = "bulbul:v4-flash"
    sarvam_voice: str = "simran_enhi_customer"
    sarvam_language: str = "auto"
    sarvam_timeout_seconds: float = Field(default=30.0, ge=5.0, le=120.0)

    # Microsoft Edge neural voices: a no-key, much more natural fallback than
    # the bundled Kokoro voice for Indian English and Hindi.
    edge_voice: str = "en-IN-NeerjaExpressiveNeural"
    edge_rate: str = "+0%"
    tts_default_speed: float = Field(default=1.0, ge=0.5, le=2.0)
    tts_min_speed: float = Field(default=0.5, gt=0.0, le=1.0)
    tts_max_speed: float = Field(default=2.0, ge=1.0, le=4.0)
    tts_max_chars: int = Field(default=1500, ge=100, le=10000)
    tts_sample_rate: int = Field(default=24000, ge=8000, le=48000)

    # --- Validators ---------------------------------------------------------
    @field_validator(
        "openrouter_api_key", "opencode_api_key", "sarvam_api_key", mode="before"
    )
    @classmethod
    def _blank_key_to_none(cls, value: object) -> object:
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("log_level", mode="before")
    @classmethod
    def _normalise_log_level(cls, value: object) -> object:
        return value.upper() if isinstance(value, str) else value

    # --- Derived values -----------------------------------------------------
    @property
    def resolved_llm_provider(self) -> Literal["opencode", "openrouter"] | None:
        """Pick the configured provider; explicit setting wins over auto."""
        if self.llm_provider == "opencode":
            return "opencode" if self.opencode_api_key else None
        if self.llm_provider == "openrouter":
            return "openrouter" if self.openrouter_api_key else None
        if self.opencode_api_key:
            return "opencode"
        if self.openrouter_api_key:
            return "openrouter"
        return None

    @property
    def llm_configured(self) -> bool:
        """True when either provider has a usable key."""
        return self.resolved_llm_provider is not None

    @property
    def resolved_llm_api_key(self) -> str | None:
        return (
            self.opencode_api_key
            if self.resolved_llm_provider == "opencode"
            else self.openrouter_api_key
        )

    @property
    def resolved_llm_base_url(self) -> str:
        return (
            self.opencode_base_url
            if self.resolved_llm_provider == "opencode"
            else self.openrouter_base_url
        )

    @property
    def resolved_llm_model(self) -> str:
        return (
            self.opencode_model
            if self.resolved_llm_provider == "opencode"
            else self.llm_model
        )

    @property
    def llm_default_headers(self) -> dict[str, str]:
        """Provider-specific headers.

        OpenCode Go rejects generic HTTP-library user agents with HTTP 403 and
        asks clients to identify themselves and send a stable session header.
        The session header is added per request, not here.
        """
        if self.resolved_llm_provider == "opencode":
            return {"User-Agent": self.opencode_user_agent}
        return {
            "HTTP-Referer": self.openrouter_site_url,
            "X-Title": self.openrouter_app_name,
        }

    @property
    def llm_extra_body(self) -> dict[str, object]:
        """Provider-specific request body fields (OpenCode reasoning budget)."""
        if self.resolved_llm_provider == "opencode" and self.llm_reasoning_effort:
            return {"reasoning_effort": self.llm_reasoning_effort}
        return {}

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def resolved_database_url(self) -> str:
        """Driver-qualified URL, defaulting to a repo-local SQLite file."""
        raw = (self.database_url or "").strip()
        if not raw:
            return f"sqlite+aiosqlite:///{DEFAULT_DATA_DIR / 'saathi.db'}"
        return normalise_database_url(raw)

    @property
    def is_sqlite(self) -> bool:
        """True for the local dev default (schema comes from ``create_all``)."""
        return self.resolved_database_url.startswith("sqlite")

    @property
    def is_pooled_database(self) -> bool:
        """True for Supabase's *transaction* pooler (port 6543).

        Session mode (port 5432) keeps session state, so prepared statements work
        there; only the transaction pooler needs ``statement_cache_size=0``.
        """
        return ":6543" in self.resolved_database_url

    @property
    def data_dir(self) -> Path:
        return DEFAULT_DATA_DIR

    @property
    def hf_cache_dir(self) -> Path:
        """Hugging Face hub cache directory used for STT weights."""
        cache = os.environ.get("HF_HUB_CACHE")
        if cache:
            return Path(cache)
        home = os.environ.get("HF_HOME")
        return Path(home) / "hub" if home else DEFAULT_HF_HOME / "hub"

    @property
    def resolved_tts_engine(self) -> Literal["kokoro", "sarvam", "edge"]:
        """Resolve ``auto`` to the best provider this machine can actually run."""
        if self.tts_engine == "sarvam":
            return "sarvam"
        if self.tts_engine == "edge":
            return "edge"
        if self.tts_engine == "auto":
            if self.sarvam_api_key:
                return "sarvam"
            import importlib.util

            if importlib.util.find_spec("edge_tts") is not None:
                return "edge"
        return "kokoro"

    @property
    def kokoro_model_file(self) -> Path:
        if self.kokoro_model_path:
            return resolve_path(self.kokoro_model_path, DEFAULT_KOKORO_DIR / "kokoro-v1.0.int8.onnx")
        base = resolve_path(self.kokoro_model_dir, DEFAULT_KOKORO_DIR)
        return base / "kokoro-v1.0.int8.onnx"

    @property
    def kokoro_voices_file(self) -> Path:
        if self.kokoro_voices_path:
            return resolve_path(self.kokoro_voices_path, DEFAULT_KOKORO_DIR / "voices-v1.0.bin")
        base = resolve_path(self.kokoro_model_dir, DEFAULT_KOKORO_DIR)
        return base / "voices-v1.0.bin"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    """Return the process-wide settings singleton."""
    return Settings()
