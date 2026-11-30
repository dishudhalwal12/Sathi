"""Speech-to-text and text-to-speech schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class STTSegment(BaseModel):
    """A timestamped transcript segment."""

    start: float
    end: float
    text: str


class STTResponse(BaseModel):
    """Result of ``POST /api/stt`` (faster-whisper + Silero VAD)."""

    text: str
    language: str
    language_probability: float
    duration: float
    segments: list[STTSegment]


class TTSRequest(BaseModel):
    """Body for ``POST /api/tts``; text is clamped server-side."""

    text: str = Field(min_length=1, max_length=20000)
    voice: str | None = Field(default=None, max_length=64)
    speed: float | None = Field(default=None, gt=0.0, le=4.0)

    @field_validator("text")
    @classmethod
    def _require_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Text must not be blank.")
        return value

    @field_validator("voice")
    @classmethod
    def _clean_voice(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        return value or None


class VoiceInfo(BaseModel):
    """A Kokoro voice available for synthesis."""

    id: str
    name: str
    lang: str
    gender: Literal["female", "male"]


class VoiceListResponse(BaseModel):
    """Wrapper so the voice catalogue can gain fields without breaking clients."""

    voices: list[VoiceInfo]
