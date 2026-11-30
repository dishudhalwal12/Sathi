"""Text-to-speech endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Response

from app.api.deps import TTSServiceDep
from app.schemas.speech import TTSRequest, VoiceListResponse

router = APIRouter(prefix="/tts", tags=["speech"])


@router.post(
    "",
    response_class=Response,
    summary="Synthesize speech with the selected voice provider",
    responses={
        200: {
            "content": {"audio/wav": {}, "audio/mpeg": {}},
            "description": "WAV or MP3 audio from the selected provider",
        },
        422: {"description": "Unknown voice or empty text"},
        503: {"description": "The TTS model or runtime is unavailable"},
    },
)
async def synthesize(payload: TTSRequest, tts: TTSServiceDep) -> Response:
    result = await tts.synthesize(text=payload.text, voice=payload.voice, speed=payload.speed)
    extension = "mp3" if result.mime == "audio/mpeg" else "wav"
    headers = {
        "Content-Disposition": f'inline; filename="saathi-reply.{extension}"',
        "Cache-Control": "no-store",
        "X-TTS-Voice": result.voice,
        "X-TTS-Sample-Rate": str(result.sample_rate),
        "X-TTS-Text-Truncated": "true" if result.truncated else "false",
    }
    return Response(content=result.audio, media_type=result.mime, headers=headers)


@router.get(
    "/voices",
    response_model=VoiceListResponse,
    summary="List available TTS voices",
    description="Voice catalog read from voices-v1.0.bin (Hindi + English + more).",
)
async def list_voices(tts: TTSServiceDep) -> VoiceListResponse:
    return VoiceListResponse(voices=await tts.get_voices())
