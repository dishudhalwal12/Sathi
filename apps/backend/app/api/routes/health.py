"""Liveness/readiness endpoint — always 200 so probes stay simple."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import (
    DatabaseReadyDep,
    SettingsDep,
    STTServiceDep,
    TTSServiceDep,
)
from app.schemas.system import HealthResponse, ModelsReady

router = APIRouter(tags=["system"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service health and model readiness",
    description=(
        "Reports whether the STT/TTS models can serve requests and whether an LLM "
        "key is configured. Returns 200 even when models are still loading."
    ),
)
async def health(
    settings: SettingsDep,
    stt: STTServiceDep,
    tts: TTSServiceDep,
    database_ready: DatabaseReadyDep,
) -> HealthResponse:
    return HealthResponse(
        status="ok" if database_ready else "degraded",
        version=settings.app_version,
        stt_model=stt.model_label,
        tts_engine=settings.tts_engine,
        llm_configured=settings.llm_configured,
        models_ready=ModelsReady(stt=stt.available, tts=tts.available),
    )
