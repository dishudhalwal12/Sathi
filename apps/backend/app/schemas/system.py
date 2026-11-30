"""Health and bootstrap-configuration schemas consumed by the PWA."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.speech import VoiceInfo


class ModelsReady(BaseModel):
    """Whether each local model can serve requests right now."""

    stt: bool
    tts: bool


class DatabaseInfo(BaseModel):
    """Which store is live, and whether the clinic schema is actually present."""

    backend: str
    ready: bool
    clinic_ready: bool
    missing_tables: list[str] = Field(default_factory=list)


class HealthResponse(BaseModel):
    """``GET /api/health`` — always returns 200 so uptime checks stay simple."""

    status: Literal["ok", "degraded"]
    version: str
    stt_model: str
    tts_engine: str
    llm_configured: bool
    models_ready: ModelsReady
    # The web client degrades on these two; both shapes are accepted by the UI.
    stt_ready: bool
    tts_ready: bool
    db_ready: bool
    database: DatabaseInfo | None = None


class ConfigFeatures(BaseModel):
    """Feature flags the frontend uses to hide unavailable controls."""

    stt: bool
    tts: bool
    llm: bool
    streaming: bool = True
    websocket: bool = True
    sessions: bool = True


class AppConfigResponse(BaseModel):
    """``GET /api/config`` — static metadata for the client bootstrap."""

    app_name: str
    tts_engine: str
    voices: list[VoiceInfo]
    stt_model: str
    llm_model: str
    features: ConfigFeatures
