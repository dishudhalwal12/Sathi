"""Speech-to-text endpoint."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, HTTPException, UploadFile, status

from app.api.deps import SettingsDep, STTServiceDep
from app.schemas.speech import STTResponse

router = APIRouter(tags=["speech"])

AudioUpload = Annotated[
    UploadFile,
    File(description="Audio recording (wav, webm, ogg, mp3)"),
]


@router.post(
    "/stt",
    response_model=STTResponse,
    summary="Transcribe speech (WAV/WebM/OGG/MP3)",
    description=(
        "Accepts a multipart field named ``audio`` and transcribes it with "
        "faster-whisper, Silero VAD enabled. Returns text, language and segments."
    ),
    responses={
        400: {"description": "The audio could not be decoded"},
        413: {"description": "Audio exceeds STT_MAX_AUDIO_MB"},
        503: {"description": "The STT model is unavailable"},
    },
)
async def transcribe(
    settings: SettingsDep,
    stt: STTServiceDep,
    audio: AudioUpload,
) -> STTResponse:
    limit = settings.stt_max_audio_mb * 1024 * 1024
    try:
        data = await audio.read(limit + 1)
    finally:
        await audio.close()

    if not data:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The 'audio' field is empty.",
        )
    if len(data) > limit:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Audio is too large; the limit is {settings.stt_max_audio_mb} MB.",
        )

    return await stt.transcribe(data, filename=audio.filename, content_type=audio.content_type)
