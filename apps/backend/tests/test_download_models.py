"""download_models.py: cache-root defaults and stale-lock recovery (unit).

The script is standalone (it runs in the Docker build stage, before ``app/`` is
copied in), so it is loaded by path instead of imported as a package module.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

from app.core.config import DEFAULT_HF_HOME, DEFAULT_KOKORO_DIR

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "download_models.py"


def _load():
    spec = importlib.util.spec_from_file_location("download_models", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


models = _load()


def _fake_cache(tmp_path: Path) -> tuple[Path, Path]:
    """A hub cache shaped like a killed download: weights plus lock litter."""
    hub = tmp_path / ".models" / "huggingface" / "hub"
    repo = hub / "models--Systran--faster-whisper-small"
    (repo / "snapshots" / "abc").mkdir(parents=True)
    weights = repo / "snapshots" / "abc" / "model.bin"
    weights.write_bytes(b"\x00" * 1024)
    (hub / ".locks").mkdir()
    (hub / ".locks" / "models--Systran--faster-whisper-small").mkdir()
    (hub / ".locks" / "models--Systran--faster-whisper-small" / "model.lock").write_text("")
    (repo / ".locks").mkdir()
    (repo / ".locks" / "model.bin.lock").write_text("")
    (hub / "leftover.lock").write_text("")
    # filelock's SoftFileLock appends another ".lock" to the fallback name.
    (hub / "leftover.lock.soft.lock").write_text("")
    return hub, weights


def test_defaults_follow_app_config() -> None:
    """Defaults must match config.py, never the Docker-only /models path."""
    hf_home, kokoro_dir = models.default_model_dirs()
    assert hf_home == DEFAULT_HF_HOME
    assert kokoro_dir == DEFAULT_KOKORO_DIR
    assert hf_home.parts[-2:] == (".models", "huggingface")
    assert Path(hf_home).is_absolute()


def test_resolve_cache_dirs_honours_hf_home_alone(tmp_path: Path) -> None:
    """HF_HOME=X must keep the hub cache under X, not app.core.config's default."""
    hf_home, hub_cache, kokoro_dir = models.resolve_cache_dirs(
        {"HF_HOME": str(tmp_path / "hf")}, DEFAULT_HF_HOME, DEFAULT_KOKORO_DIR
    )
    assert hf_home == tmp_path / "hf"
    assert hub_cache == tmp_path / "hf" / "hub"
    assert kokoro_dir == DEFAULT_KOKORO_DIR


def test_resolve_cache_dirs_prefers_explicit_overrides(tmp_path: Path) -> None:
    hf_home, hub_cache, kokoro_dir = models.resolve_cache_dirs(
        {
            "HF_HOME": str(tmp_path / "hf"),
            "HF_HUB_CACHE": str(tmp_path / "cache"),
            "KOKORO_MODEL_DIR": str(tmp_path / "kokoro"),
        },
        DEFAULT_HF_HOME,
        DEFAULT_KOKORO_DIR,
    )
    assert (hf_home, hub_cache, kokoro_dir) == (
        tmp_path / "hf",
        tmp_path / "cache",
        tmp_path / "kokoro",
    )


def test_resolve_cache_dirs_falls_back_to_repo_local_defaults() -> None:
    hf_home, hub_cache, kokoro_dir = models.resolve_cache_dirs(
        {}, DEFAULT_HF_HOME, DEFAULT_KOKORO_DIR
    )
    assert (hf_home, hub_cache, kokoro_dir) == (
        DEFAULT_HF_HOME,
        DEFAULT_HF_HOME / "hub",
        DEFAULT_KOKORO_DIR,
    )


def test_clear_stale_locks_removes_litter_but_keeps_weights(tmp_path: Path) -> None:
    hub, weights = _fake_cache(tmp_path)

    removed = models.clear_stale_locks(hub)

    assert removed == 4
    assert not (hub / ".locks").exists()
    assert not (hub / "models--Systran--faster-whisper-small" / ".locks").exists()
    assert not (hub / "leftover.lock").exists()
    assert weights.read_bytes() == b"\x00" * 1024


def test_clear_stale_locks_is_idempotent(tmp_path: Path) -> None:
    hub, _ = _fake_cache(tmp_path)
    models.clear_stale_locks(hub)
    assert models.clear_stale_locks(hub) == 0
    assert models.find_lock_paths(hub) == []


def test_clear_stale_locks_missing_cache_is_harmless(tmp_path: Path) -> None:
    assert models.clear_stale_locks(tmp_path / "absent") == 0
