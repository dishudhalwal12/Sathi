"""Liveness/readiness endpoint — always 200 so probes stay simple."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import (
    DatabaseReadyDep,
    SettingsDep,
    STTServiceDep,
    TTSServiceDep,
)
from app.schemas.system import DatabaseInfo, HealthResponse, ModelsReady
from app.services import db as db_service

router = APIRouter(tags=["system"])


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service health, model readiness and database status",
    description=(
        "Reports whether STT/TTS can serve requests, whether an LLM key is "
        "configured, and which database is connected. `database.clinic_ready=false` "
        "means `database/init.sql` has not been applied yet — the clinic endpoints "
        "will 500 until it is. Returns 200 even while models are still loading."
    ),
)
async def health(
    settings: SettingsDep,
    stt: STTServiceDep,
    tts: TTSServiceDep,
    database_ready: DatabaseReadyDep,
) -> HealthResponse:
    db_info = db_service.info()
    return HealthResponse(
        status="ok" if database_ready else "degraded",
        version=settings.app_version,
        stt_model=stt.model_label,
        tts_engine=settings.tts_engine,
        llm_configured=settings.llm_configured,
        models_ready=ModelsReady(stt=stt.available, tts=tts.available),
        stt_ready=stt.available,
        tts_ready=tts.available,
        db_ready=database_ready,
        database=DatabaseInfo(**db_info) if db_info else None,
    )
