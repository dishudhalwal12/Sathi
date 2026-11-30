"""Bootstrap configuration for the PWA (voices, models, feature flags)."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import SettingsDep, STTServiceDep, TTSServiceDep
from app.schemas.system import AppConfigResponse, ConfigFeatures

router = APIRouter(tags=["system"])


@router.get(
    "/config",
    response_model=AppConfigResponse,
    summary="App configuration snapshot",
    description=(
        "Static metadata and feature flags for the client bootstrap. Always "
        "available, even when the ML models are not installed yet."
    ),
)
async def app_config(
    settings: SettingsDep,
    stt: STTServiceDep,
    tts: TTSServiceDep,
) -> AppConfigResponse:
    return AppConfigResponse(
        app_name=settings.app_name,
        tts_engine=settings.tts_engine,
        voices=await tts.get_voices(),
        stt_model=stt.model_label,
        llm_model=settings.llm_model,
        features=ConfigFeatures(
            stt=stt.available,
            tts=tts.available,
            llm=settings.llm_configured,
        ),
    )
