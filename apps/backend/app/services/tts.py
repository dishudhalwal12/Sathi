"""Text-to-speech providers: Sarvam Bulbul, Edge neural voices, and Kokoro ONNX.

Provider selection is deliberately explicit:

* ``sarvam`` — Sarvam Bulbul V4 Flash. The best natural Indian-English and
  Hinglish voice we tested, with sub-250 ms time-to-first-audio on Sarvam's
  streaming stack. Requires ``SARVAM_API_KEY``.
* ``edge`` — Microsoft Edge neural voices (``en-IN-NeerjaNeural`` by default).
  No key, far more natural than the bundled Kokoro voice for Indian English.
* ``kokoro`` — the offline ONNX fallback baked into the Docker image.
* ``auto`` — Sarvam when a key exists, then Edge when installed, then Kokoro.

The service keeps the original Kokoro voice-catalog behaviour and exposes the
same ``SynthesizedAudio`` contract to the REST and WebSocket layers.
"""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import io
import logging
import re
import time
from collections.abc import AsyncIterator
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

#: Curated Sarvam Bulbul V4 Flash personas. These are the voices that sound
#: conversational rather than like a public-address announcement; the full
#: 200+ catalog is documented at docs.sarvam.ai.
_SARVAM_VOICES: tuple[VoiceInfo, ...] = (
    VoiceInfo(
        id="simran_enhi_customer",
        name="Simran — warm customer care (Hinglish)",
        lang="en-IN",
        gender="female",
    ),
    VoiceInfo(
        id="ishita_enhi_customer_expressive",
        name="Ishita — expressive customer care (Hinglish)",
        lang="en-IN",
        gender="female",
    ),
    VoiceInfo(
        id="neha_en_customer",
        name="Neha — Indian English customer care",
        lang="en-IN",
        gender="female",
    ),
    VoiceInfo(
        id="shubh_enhi_ads",
        name="Shubh — confident Hinglish host",
        lang="en-IN",
        gender="male",
    ),
    VoiceInfo(
        id="ritu_hi_customer",
        name="Ritu — Hindi customer care",
        lang="hi-IN",
        gender="female",
    ),
    VoiceInfo(
        id="shreya_hi_conversational",
        name="Shreya — natural Hindi conversation",
        lang="hi-IN",
        gender="female",
    ),
    VoiceInfo(
        id="aditya_hi_conversational",
        name="Aditya — natural Hindi conversation",
        lang="hi-IN",
        gender="male",
    ),
)

#: Microsoft Edge neural voices, all available without an API key.
_EDGE_VOICES: tuple[VoiceInfo, ...] = (
    VoiceInfo(
        id="en-IN-NeerjaExpressiveNeural",
        name="Neerja Expressive — Indian English",
        lang="en-IN",
        gender="female",
    ),
    VoiceInfo(
        id="en-IN-NeerjaNeural",
        name="Neerja — Indian English",
        lang="en-IN",
        gender="female",
    ),
    VoiceInfo(
        id="en-IN-PrabhatNeural",
        name="Prabhat — Indian English",
        lang="en-IN",
        gender="male",
    ),
    VoiceInfo(
        id="hi-IN-SwaraNeural",
        name="Swara — Hindi",
        lang="hi-IN",
        gender="female",
    ),
    VoiceInfo(
        id="hi-IN-MadhurNeural",
        name="Madhur — Hindi",
        lang="hi-IN",
        gender="male",
    ),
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

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")


@dataclass(frozen=True, slots=True)
class SynthesizedAudio:
    """A rendered audio clip plus metadata surfaced through response headers."""

    audio: bytes
    sample_rate: int
    voice: str
    text: str
    truncated: bool
    mime: str = "audio/wav"


class TTSService:
    """Owns the selected TTS provider, its catalog, and any local ONNX model."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._model: Any | None = None
        self._load_lock = asyncio.Lock()
        self._voices: list[VoiceInfo] | None = None
        self._voices_lock = asyncio.Lock()
        self._last_error: str | None = None

    # --- readiness ---------------------------------------------------------

    @property
    def engine_name(self) -> str:
        """The provider actually in use (``auto`` resolved)."""
        return self._settings.resolved_tts_engine

    @property
    def engine_enabled(self) -> bool:
        return self.engine_name in {"kokoro", "sarvam", "edge"}

    @property
    def package_available(self) -> bool:
        if self.engine_name == "sarvam":
            return importlib.util.find_spec("httpx") is not None
        if self.engine_name == "edge":
            return importlib.util.find_spec("edge_tts") is not None
        return (
            importlib.util.find_spec("kokoro_onnx") is not None
            and importlib.util.find_spec("soundfile") is not None
        )

    @property
    def files_present(self) -> bool:
        if self.engine_name != "kokoro":
            return True
        return (
            self._settings.kokoro_model_file.is_file()
            and self._settings.kokoro_voices_file.is_file()
        )

    @property
    def available(self) -> bool:
        """Cheap readiness check used by /api/health and /api/config."""
        if self.engine_name == "sarvam":
            return bool(self._settings.sarvam_api_key)
        if self.engine_name == "edge":
            return self.package_available
        return (
            self.engine_enabled
            and self.package_available
            and self.files_present
            and self._last_error is None
        )

    # --- voice catalog -----------------------------------------------------

    async def get_voices(self) -> list[VoiceInfo]:
        """Return the voice catalog, reading the Kokoro archive at most once."""
        if self._voices is None:
            async with self._voices_lock:
                if self._voices is None:
                    self._voices = await asyncio.to_thread(self._read_voices)
        return list(self._voices)

    def _read_voices(self) -> list[VoiceInfo]:
        if self.engine_name == "sarvam":
            return list(_SARVAM_VOICES)
        if self.engine_name == "edge":
            return list(_EDGE_VOICES)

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
        await self.get_voices()
        if self.engine_name == "kokoro":
            await self._ensure_model()

    # --- synthesis ---------------------------------------------------------

    async def synthesize(
        self,
        *,
        text: str,
        voice: str | None = None,
        speed: float | None = None,
    ) -> SynthesizedAudio:
        """Render ``text`` with the selected provider.

        Input validation (unknown voice, empty text) runs *before* the model
        availability check so callers always get a 422 for a bad request, even
        when a cloud key is missing or the ONNX files were never downloaded.
        """
        prepared_text, requested_voice, speed_value, truncated = await self._resolve_request(
            text, voice, speed
        )
        if self.engine_name == "sarvam":
            return await self._synthesize_sarvam(
                prepared_text, requested_voice, speed_value, truncated
            )
        if self.engine_name == "edge":
            return await self._synthesize_edge(
                prepared_text, requested_voice, speed_value, truncated
            )
        return await self._synthesize_kokoro(
            prepared_text, requested_voice, speed_value, truncated
        )

    async def stream_synthesize(
        self,
        *,
        text: str,
        voice: str | None = None,
        speed: float | None = None,
    ) -> AsyncIterator[tuple[bytes, str]]:
        """Yield encoded audio pieces as they are produced.

        Edge is the important path: its WebSocket returns MP3 fragments every
        few tens of milliseconds, so the browser can start playing long before
        the sentence is finished. WAV providers yield one complete clip.
        """
        prepared_text, requested_voice, speed_value, truncated = await self._resolve_request(
            text, voice, speed
        )
        if self.engine_name != "edge":
            if self.engine_name == "sarvam":
                rendered = await self._synthesize_sarvam(
                    prepared_text, requested_voice, speed_value, truncated
                )
            else:
                rendered = await self._synthesize_kokoro(
                    prepared_text, requested_voice, speed_value, truncated
                )
            yield rendered.audio, rendered.mime
            return

        try:
            import edge_tts
        except ImportError as exc:
            raise ModelUnavailableError(self._unavailable_message()) from exc

        rate_percent = round((speed_value - 1.0) * 100)
        communicate = edge_tts.Communicate(
            prepared_text, voice=requested_voice, rate=f"{rate_percent:+d}%"
        )
        started = time.perf_counter()
        first = True
        try:
            async for chunk in communicate.stream():
                if chunk.get("type") != "audio" or not chunk.get("data"):
                    continue
                if first:
                    first = False
                    logger.info(
                        "Edge TTS stream voice=%s chars=%s ttfb=%.0fms",
                        requested_voice,
                        len(prepared_text),
                        (time.perf_counter() - started) * 1000,
                    )
                yield chunk["data"], "audio/mpeg"
        except Exception as exc:
            logger.warning("Edge TTS stream failed: %s", exc)
            raise SaathiError(
                "The fallback voice service could not be reached. Please try again."
            ) from exc

    async def _resolve_request(
        self, text: str, voice: str | None, speed: float | None
    ) -> tuple[str, str, float, bool]:
        """Validate and normalise a synthesis request (shared by REST and stream)."""
        voices = await self.get_voices()
        voice_ids = [info.id for info in voices]

        default_voice = self._default_voice()
        requested_voice = (voice or "").strip() or default_voice
        if requested_voice not in voice_ids:
            if voice:
                sample = ", ".join(sorted(voice_ids)[:8])
                raise InvalidRequestError(
                    f"Voice {requested_voice!r} is not available. Try one of: {sample} …"
                )
            # The configured default is missing from this catalog: degrade.
            requested_voice = voice_ids[0]
            logger.warning(
                "TTS default voice %r is unavailable; using %r",
                default_voice,
                requested_voice,
            )

        prepared_text, truncated = self._prepare_text(text)
        if not prepared_text:
            raise InvalidRequestError("Nothing to synthesize: the text is empty after cleaning.")

        if not self.available:
            raise ModelUnavailableError(self._unavailable_message())

        return prepared_text, requested_voice, self._clamp_speed(speed), truncated

    async def _synthesize_kokoro(
        self, text: str, voice: str, speed: float, truncated: bool
    ) -> SynthesizedAudio:
        model = await self._ensure_model()
        try:
            audio, sample_rate = await asyncio.to_thread(self._render, model, text, voice, speed)
        except Exception as exc:
            logger.exception("Kokoro TTS synthesis failed")
            raise SaathiError(
                "Text-to-speech could not generate audio for this text. Please try again."
            ) from exc

        return SynthesizedAudio(
            audio=audio,
            sample_rate=sample_rate,
            voice=voice,
            text=text,
            truncated=truncated,
            mime="audio/wav",
        )

    async def _synthesize_sarvam(
        self, text: str, voice: str, speed: float, truncated: bool
    ) -> SynthesizedAudio:
        """Synthesize with Sarvam Bulbul V4 Flash.

        Sarvam's REST endpoint returns base64 WAV audio. It is fast enough for
        conversation (the model advertises <250 ms time-to-first-audio) and
        avoids a second long-lived socket in the backend.
        """
        api_key = (self._settings.sarvam_api_key or "").strip()
        if not api_key:
            raise ModelUnavailableError(self._unavailable_message())

        import httpx

        payload = {
            "text": text,
            "language_code": self._sarvam_language(text),
            "speaker": voice,
            "model": self._settings.sarvam_model,
            "pace": speed,
            "pitch": 0.0,
            "loudness": 1.0,
            "temperature": 0.5,
            "enable_preprocessing": True,
            "output_audio_codec": "wav",
            "speech_sample_rate": 24000,
        }
        headers = {
            "api-subscription-key": api_key,
            "Content-Type": "application/json",
        }
        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=self._settings.sarvam_timeout_seconds) as client:
                response = await client.post(
                    f"{self._settings.sarvam_base_url.rstrip('/')}/text-to-speech",
                    json=payload,
                    headers=headers,
                )
        except httpx.HTTPError as exc:
            logger.warning("Sarvam TTS request failed: %s", exc)
            raise SaathiError(
                "The premium voice service could not be reached. Please try again."
            ) from exc

        if response.status_code != 200:
            detail = _sarvam_error(response)
            logger.warning("Sarvam TTS HTTP %s: %s", response.status_code, detail)
            raise SaathiError(f"Premium voice generation failed: {detail}")

        try:
            data = response.json()
            encoded = (data.get("audios") or [None])[0]
            if not encoded:
                raise ValueError("Sarvam returned no audio")
            audio = base64.b64decode(encoded)
        except (ValueError, TypeError, KeyError) as exc:
            logger.warning("Sarvam TTS returned an unexpected body: %s", response.text[:300])
            raise SaathiError("Premium voice generation returned an invalid response.") from exc

        logger.info(
            "Sarvam TTS voice=%s chars=%s latency=%.0fms",
            voice,
            len(text),
            (time.perf_counter() - started) * 1000,
        )
        return SynthesizedAudio(
            audio=audio,
            sample_rate=24000,
            voice=voice,
            text=text,
            truncated=truncated,
            mime="audio/wav",
        )

    async def _synthesize_edge(
        self, text: str, voice: str, speed: float, truncated: bool
    ) -> SynthesizedAudio:
        """Synthesize with Microsoft Edge's neural TTS (no key required)."""
        try:
            import edge_tts
        except ImportError as exc:
            raise ModelUnavailableError(self._unavailable_message()) from exc

        # Edge exposes rate as a signed percentage, not a multiplier.
        rate_percent = round((speed - 1.0) * 100)
        rate = f"{rate_percent:+d}%"
        started = time.perf_counter()
        try:
            communicate = edge_tts.Communicate(text, voice=voice, rate=rate)
            chunks: list[bytes] = []
            async for chunk in communicate.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    chunks.append(chunk["data"])
        except Exception as exc:
            logger.warning("Edge TTS failed: %s", exc)
            raise SaathiError(
                "The fallback voice service could not be reached. Please try again."
            ) from exc

        audio = b"".join(chunks)
        if not audio:
            raise SaathiError("The fallback voice service returned no audio.")
        logger.info(
            "Edge TTS voice=%s chars=%s latency=%.0fms",
            voice,
            len(text),
            (time.perf_counter() - started) * 1000,
        )
        return SynthesizedAudio(
            audio=audio,
            sample_rate=24000,
            voice=voice,
            text=text,
            truncated=truncated,
            mime="audio/mpeg",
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
        audio = np.nan_to_num(
            np.asarray(samples, dtype=np.float32), nan=0.0, posinf=1.0, neginf=-1.0
        )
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

    def _default_voice(self) -> str:
        if self.engine_name == "sarvam":
            return self._settings.sarvam_voice
        if self.engine_name == "edge":
            return self._settings.edge_voice
        return self._settings.tts_default_voice

    def _sarvam_language(self, text: str) -> str:
        configured = (self._settings.sarvam_language or "").strip()
        if configured and configured.lower() != "auto":
            return configured
        return "hi-IN" if _DEVANAGARI_RE.search(text) else "en-IN"

    def _unavailable_message(self) -> str:
        if self.engine_name == "sarvam":
            if not self._settings.sarvam_api_key:
                return (
                    "Premium voice (Sarvam Bulbul V4 Flash) needs SARVAM_API_KEY. "
                    "Add it to .env and restart the API, or set TTS_ENGINE=auto to use "
                    "the Edge fallback until the key is available."
                )
            return "Premium voice is unavailable. Check SARVAM_API_KEY and the server logs."
        if self.engine_name == "edge":
            return (
                "Edge neural voices need the 'edge-tts' package. Install the backend "
                "requirements and restart the API, or set TTS_ENGINE=kokoro."
            )
        if self._settings.tts_engine == "veena":
            return (
                "TTS_ENGINE=veena is not installed in this build. Set TTS_ENGINE=kokoro "
                "or TTS_ENGINE=sarvam."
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


def _sarvam_error(response: Any) -> str:
    """Extract a human-readable message from Sarvam's error envelope."""
    try:
        body = response.json()
    except ValueError:
        return response.text[:200] or f"HTTP {response.status_code}"
    error = body.get("error") if isinstance(body, dict) else None
    if isinstance(error, dict):
        return str(error.get("message") or error.get("code") or "unknown error")
    if isinstance(body, dict) and body.get("detail"):
        return str(body["detail"])
    return f"HTTP {response.status_code}"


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
