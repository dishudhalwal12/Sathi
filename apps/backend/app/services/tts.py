"""Kokoro ONNX text-to-speech: lazy loading, WAV output and the voice catalog.

Model files are resolved from ``KOKORO_MODEL_DIR`` / ``KOKORO_MODEL_PATH`` with
a repo-local default. The voice catalog is read straight from the ``voices-v1.0.bin``
archive (a NumPy ``.npz``) so listing voices never requires loading the ONNX graph.
"""

from __future__ import annotations

import asyncio
import importlib.util
import io
import logging
import re
from dataclasses import dataclass
from typing import Any

from app.core.config import Settings
from app.core.exceptions import InvalidRequestError, ModelUnavailableError, SaathiError
from app.schemas.speech import VoiceInfo

logger = logging.getLogger(__name__)

#: Kokoro v1.0 ships more voices than we list here; this is only the fallback
#: catalog used when the voices file has not been downloaded yet, so /api/config
#: can still describe the intended voice set.
_FALLBACK_VOICES: tuple[str, ...] = (
    "af_heart",
    "af_bella",
    "af_nicole",
    "af_aoede",
    "af_kore",
    "af_sarah",
    "af_sky",
    "af_alloy",
    "am_adam",
    "am_michael",
    "am_fenrir",
    "am_puck",
    "am_echo",
    "bf_emma",
    "bf_isabella",
    "bm_george",
    "bm_lewis",
    "hf_alpha",
    "hf_beta",
    "hm_omega",
    "hm_psi",
    "ef_dora",
    "em_alex",
    "ff_siwis",
    "if_sara",
    "im_nicola",
    "jf_alpha",
    "jm_kumo",
    "pf_dora",
    "pm_alex",
    "zf_xiaobei",
    "zm_yunxi",
)

#: Voice id layout: <language letter><gender letter>_<name>.
_LANGUAGE_BY_PREFIX: dict[str, str] = {
    "a": "en-US",
    "b": "en-GB",
    "e": "es-ES",
    "f": "fr-FR",
    "h": "hi-IN",
    "i": "it-IT",
    "j": "ja-JP",
    "p": "pt-BR",
    "z": "zh-CN",
}

#: espeak-ng language codes (what Kokoro's phonemizer expects).
_LANG_ARG_BY_PREFIX: dict[str, str] = {
    "a": "en-us",
    "b": "en-gb",
    "e": "es",
    "f": "fr",
    "h": "hi",
    "i": "it",
    "j": "ja",
    "p": "pt-br",
    "z": "cmn",
}

#: Character ranges treated as sentence boundaries when clamping long text.
_SENTENCE_BOUNDARIES = (". ", "? ", "! ", "। ", "… ", "; ", ", ")


@dataclass(frozen=True, slots=True)
class SynthesizedAudio:
    """A rendered WAV clip plus metadata surfaced through response headers."""

    audio: bytes
    sample_rate: int
    voice: str
    text: str
    truncated: bool


class TTSService:
    """Owns the process-wide Kokoro model and the voice catalog."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._model: Any | None = None
        self._load_lock = asyncio.Lock()
        self._voices: list[VoiceInfo] | None = None
        self._voices_lock = asyncio.Lock()
        self._last_error: str | None = None

    # --- readiness ---------------------------------------------------------

    @property
    def engine_enabled(self) -> bool:
        """This build ships the Kokoro engine only."""
        return self._settings.tts_engine == "kokoro"

    @property
    def package_available(self) -> bool:
        return (
            importlib.util.find_spec("kokoro_onnx") is not None
            and importlib.util.find_spec("soundfile") is not None
        )

    @property
    def files_present(self) -> bool:
        return (
            self._settings.kokoro_model_file.is_file()
            and self._settings.kokoro_voices_file.is_file()
        )

    @property
    def available(self) -> bool:
        """Cheap readiness check used by /api/health and /api/config."""
        return (
            self.engine_enabled
            and self.package_available
            and self.files_present
            and self._last_error is None
        )

    # --- voice catalog -----------------------------------------------------

    async def get_voices(self) -> list[VoiceInfo]:
        """Return the voice catalog, reading the voices archive at most once."""
        if self._voices is None:
            async with self._voices_lock:
                if self._voices is None:
                    self._voices = await asyncio.to_thread(self._read_voices)
        return list(self._voices)

    def _read_voices(self) -> list[VoiceInfo]:
        voices_path = self._settings.kokoro_voices_file
        if not voices_path.is_file():
            logger.warning(
                "Kokoro voices file not found at %s; serving the built-in voice catalog",
                voices_path,
            )
            return [_voice_info(voice_id) for voice_id in _FALLBACK_VOICES]

        try:
            import numpy as np

            with np.load(voices_path, allow_pickle=False) as archive:
                voice_ids = sorted(str(name) for name in archive.files)
        except Exception:
            logger.exception(
                "Could not read the Kokoro voices file at %s; serving the built-in catalog",
                voices_path,
            )
            return [_voice_info(voice_id) for voice_id in _FALLBACK_VOICES]

        if not voice_ids:
            return [_voice_info(voice_id) for voice_id in _FALLBACK_VOICES]
        return [_voice_info(voice_id) for voice_id in voice_ids]

    # --- model loading -----------------------------------------------------

    async def _ensure_model(self) -> Any:
        if self._model is not None:
            return self._model

        if not self.available:
            raise ModelUnavailableError(self._unavailable_message())

        async with self._load_lock:
            if self._model is not None:
                return self._model

            logger.info("Loading Kokoro ONNX model from %s", self._settings.kokoro_model_file)
            self._last_error = None
            try:
                self._model = await asyncio.to_thread(self._load_model)
            except Exception as exc:
                self._last_error = f"{type(exc).__name__}: {exc}"
                logger.exception("Failed to load the Kokoro TTS model")
                raise ModelUnavailableError(
                    "Text-to-speech could not load its model. Check the server logs and "
                    "that the ONNX runtime is installed for this platform."
                ) from exc
            logger.info("TTS model ready")
            return self._model

    def _load_model(self) -> Any:
        from kokoro_onnx import Kokoro

        return Kokoro(
            str(self._settings.kokoro_model_file),
            str(self._settings.kokoro_voices_file),
        )

    async def warm(self) -> None:
        """Best-effort background load triggered from the lifespan handler."""
        await self._ensure_model()
        await self.get_voices()

    # --- synthesis ---------------------------------------------------------

    async def synthesize(
        self,
        *,
        text: str,
        voice: str | None = None,
        speed: float | None = None,
    ) -> SynthesizedAudio:
        """Render ``text`` to a 16-bit PCM WAV clip.

        Input validation (unknown voice, empty text) runs *before* the model
        availability check so callers always get a 422 for a bad request, even
        on a machine where the model files were never downloaded.
        """
        voices = await self.get_voices()
        voice_ids = [info.id for info in voices]

        requested_voice = (voice or "").strip() or self._settings.tts_default_voice
        if requested_voice not in voice_ids:
            if voice:
                sample = ", ".join(sorted(voice_ids)[:8])
                raise InvalidRequestError(
                    f"Voice {requested_voice!r} is not available. Try one of: {sample} …"
                )
            # The configured default is missing from this voices file: degrade.
            requested_voice = min(voice_ids)
            logger.warning(
                "TTS default voice %r is unavailable; using %r",
                self._settings.tts_default_voice,
                requested_voice,
            )

        prepared_text, truncated = self._prepare_text(text)
        if not prepared_text:
            raise InvalidRequestError("Nothing to synthesize: the text is empty after cleaning.")

        if not self.available:
            raise ModelUnavailableError(self._unavailable_message())

        model = await self._ensure_model()
        speed_value = self._clamp_speed(speed)
        try:
            audio, sample_rate = await asyncio.to_thread(
                self._render, model, prepared_text, requested_voice, speed_value
            )
        except Exception as exc:
            logger.exception("TTS synthesis failed")
            raise SaathiError(
                "Text-to-speech could not generate audio for this text. Please try again."
            ) from exc

        return SynthesizedAudio(
            audio=audio,
            sample_rate=sample_rate,
            voice=requested_voice,
            text=prepared_text,
            truncated=truncated,
        )

    def _render(self, model: Any, text: str, voice: str, speed: float) -> tuple[bytes, int]:
        import numpy as np
        import soundfile as sf

        samples, sample_rate = model.create(
            text,
            voice=voice,
            speed=speed,
            lang=_lang_arg_for(voice),
        )
        audio = np.nan_to_num(np.asarray(samples, dtype=np.float32), nan=0.0, posinf=1.0, neginf=-1.0)
        np.clip(audio, -1.0, 1.0, out=audio)

        buffer = io.BytesIO()
        sf.write(buffer, audio, sample_rate, format="WAV", subtype="PCM_16")
        return buffer.getvalue(), int(sample_rate)

    def _prepare_text(self, text: str) -> tuple[str, bool]:
        """Collapse whitespace and clamp to ``TTS_MAX_CHARS`` at a boundary."""
        cleaned = re.sub(r"\s+", " ", text).strip()
        limit = self._settings.tts_max_chars
        if len(cleaned) <= limit:
            return cleaned, False

        cut = cleaned[:limit]
        for boundary in _SENTENCE_BOUNDARIES:
            index = cut.rfind(boundary)
            if index >= limit // 2:
                cut = cut[: index + 1]
                break
        else:
            index = cut.rfind(" ")
            if index > 0:
                cut = cut[:index]
        return cut.strip(), True

    def _clamp_speed(self, speed: float | None) -> float:
        value = self._settings.tts_default_speed if speed is None else float(speed)
        return max(self._settings.tts_min_speed, min(self._settings.tts_max_speed, value))

    def _unavailable_message(self) -> str:
        if not self.engine_enabled:
            return (
                f"TTS_ENGINE={self._settings.tts_engine!r} is configured, but this build "
                "ships the Kokoro engine only. Set TTS_ENGINE=kokoro (the optional Veena "
                "stack is not installed)."
            )
        if not self.files_present:
            missing = [
                str(path)
                for path in (self._settings.kokoro_model_file, self._settings.kokoro_voices_file)
                if not path.is_file()
            ]
            return (
                "Text-to-speech model files are missing: "
                f"{', '.join(missing)}. Download kokoro-v1.0.int8.onnx and voices-v1.0.bin "
                f"into {self._settings.kokoro_model_file.parent} (see apps/backend/README.md) "
                "and restart the API."
            )
        if not self.package_available:
            return (
                "Text-to-speech is unavailable: the 'kokoro-onnx' or 'soundfile' package is "
                "not installed. Install the backend requirements and restart the API."
            )
        return (
            "Text-to-speech could not be initialised "
            f"({self._last_error or 'unknown error'}). Check the server logs."
        )


def _voice_info(voice_id: str) -> VoiceInfo:
    """Derive catalog metadata from a Kokoro voice id."""
    prefix = voice_id[:1]
    lang = _LANGUAGE_BY_PREFIX.get(prefix, "en-US")
    gender = "male" if voice_id[1:2] == "m" else "female"
    raw_name = voice_id.split("_", 1)[-1].replace("_", " ").strip()
    name = raw_name.title() if raw_name else voice_id
    return VoiceInfo(id=voice_id, name=name, lang=lang, gender=gender)


def _lang_arg_for(voice_id: str) -> str:
    """Map a voice id to the espeak-ng language code Kokoro expects."""
    return _LANG_ARG_BY_PREFIX.get(voice_id[:1], "en-us")
