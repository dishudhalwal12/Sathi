"""Health and bootstrap-configuration schemas consumed by the PWA."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

from app.schemas.speech import VoiceInfo


class ModelsReady(BaseModel):
    """Whether each local model can serve requests right now."""

    stt: bool
    tts: bool


class HealthResponse(BaseModel):
    """``GET /api/health`` — always returns 200 so uptime checks stay simple."""

    status: Literal["ok", "degraded"]
    version: str
    stt_model: str
    tts_engine: str
    llm_configured: bool
    models_ready: ModelsReady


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
