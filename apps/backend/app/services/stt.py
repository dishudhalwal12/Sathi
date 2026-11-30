"""Lazy faster-whisper speech-to-text with Silero VAD enabled.

The model is loaded on the first transcription (or by the background warm-up
task in the lifespan handler), never at import time. Until then ``available``
stays false and the endpoint returns an actionable 503.
"""

from __future__ import annotations

import asyncio
import importlib.util
import io
import logging
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.core.exceptions import AudioDecodeError, ModelUnavailableError
from app.schemas.speech import STTResponse, STTSegment

logger = logging.getLogger(__name__)

#: Formats PyAV can normally decode for us.
_SUPPORTED_HINTS = "wav, webm, ogg, mp3 or m4a"
_AUDIO_EXTENSIONS = {
    "wav",
    "wave",
    "webm",
    "ogg",
    "oga",
    "mp3",
    "mpeg",
    "m4a",
    "mp4",
    "flac",
    "aac",
}
_AUDIO_CONTENT_TYPES = ("audio/", "video/webm", "video/ogg", "application/ogg", "application/octet-stream")


class STTService:
    """Owns the process-wide faster-whisper model."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._model: Any | None = None
        self._load_lock = asyncio.Lock()
        self._last_error: str | None = None

    # --- readiness ---------------------------------------------------------

    @property
    def package_available(self) -> bool:
        """Whether the faster-whisper runtime is importable."""
        return importlib.util.find_spec("faster_whisper") is not None

    def locate_model(self) -> Path | None:
        """Find a complete faster-whisper model locally (path or HF cache)."""
        return self._resolve_model_source()[0]

    def _resolve_model_source(self) -> tuple[Path | None, str]:
        """Return the usable model directory and the label to report to clients."""
        configured = self._settings.stt_model.strip()
        if not configured:
            return None, configured

        local = Path(configured).expanduser()
        if local.is_dir():
            return local.resolve(), configured

        cache = self._settings.hf_cache_dir
        if not cache.is_dir():
            return None, configured

        # A Hugging Face repo id such as "Systran/faster-whisper-small" maps to
        # the cache folder "models--Systran--faster-whisper-small".
        explicit_repo_name = f"models--{configured.replace('/', '--')}"
        repos = sorted(path for path in cache.glob("models--*--faster-whisper-*") if path.is_dir())
        preferred = [repo for repo in repos if repo.name == explicit_repo_name]
        preferred += [
            repo
            for repo in repos
            if repo not in preferred and repo.name.endswith(f"faster-whisper-{configured}")
        ]
        for repo in [*preferred, *(repo for repo in repos if repo not in preferred)]:
            snapshot = _complete_snapshot(repo)
            if snapshot is not None:
                if repo not in preferred:
                    logger.warning(
                        "STT model %r is not cached; using the cached model %s instead",
                        configured,
                        _repo_id(repo),
                    )
                    return snapshot, _repo_id(repo)
                return snapshot, configured
        return None, configured

    @property
    def model_label(self) -> str:
        """The model actually serving requests (falls back to the configured name)."""
        return self._resolve_model_source()[1]

    @property
    def available(self) -> bool:
        """Cheap readiness check used by /api/health and /api/config."""
        return (
            self.package_available
            and self._last_error is None
            and self.locate_model() is not None
        )

    # --- model loading -----------------------------------------------------

    async def _ensure_model(self) -> Any:
        if self._model is not None:
            return self._model

        async with self._load_lock:
            if self._model is not None:
                return self._model

            if not self.package_available:
                raise ModelUnavailableError(
                    "Speech-to-text is unavailable: the 'faster-whisper' package is not "
                    "installed. Install the backend requirements and restart the API."
                )

            model_dir = self.locate_model()
            if model_dir is None:
                raise ModelUnavailableError(self._missing_model_message())

            logger.info(
                "Loading faster-whisper model from %s (device=%s, compute_type=%s)",
                model_dir,
                self._settings.stt_device,
                self._settings.stt_compute_type,
            )
            self._last_error = None
            try:
                self._model = await asyncio.to_thread(self._load_model, model_dir)
            except Exception as exc:
                self._last_error = f"{type(exc).__name__}: {exc}"
                logger.exception("Failed to load the STT model from %s", model_dir)
                raise ModelUnavailableError(
                    "Speech-to-text could not load its model. Check the server logs — the "
                    "configured device or compute type may not be supported here."
                ) from exc
            logger.info("STT model ready")
            return self._model

    def _load_model(self, model_dir: Path) -> Any:
        from faster_whisper import WhisperModel

        return WhisperModel(
            str(model_dir),
            device=self._settings.stt_device,
            compute_type=self._settings.stt_compute_type,
            cpu_threads=self._settings.stt_cpu_threads,
            num_workers=1,
            local_files_only=True,
        )

    async def warm(self) -> None:
        """Best-effort background load triggered from the lifespan handler."""
        await self._ensure_model()

    def _missing_model_message(self) -> str:
        model = self._settings.stt_model
        return (
            f"Speech-to-text model {model!r} was not found locally. Download a "
            f"CTranslate2 Whisper model into the Hugging Face cache "
            f"({self._settings.hf_cache_dir}) — for example "
            f"`huggingface-cli download Systran/faster-whisper-{model}` — then restart "
            "the API. Alternatively set STT_MODEL to a local model directory."
        )

    # --- transcription -----------------------------------------------------

    async def transcribe(
        self,
        audio: bytes,
        *,
        filename: str | None = None,
        content_type: str | None = None,
        low_latency: bool = False,
    ) -> STTResponse:
        """Transcribe raw audio bytes with VAD filtering.

        ``low_latency`` is used by the live voice socket: the client has already
        endpointed the utterance, so the Silero pass and beam search only add
        delay. Greedy decoding is ~2x faster for short conversational turns and
        is accurate enough for clinic vocabulary.
        """
        if not audio:
            raise AudioDecodeError("The uploaded audio file is empty.")
        if not _looks_like_audio(filename, content_type):
            received = content_type or filename or "unknown"
            raise AudioDecodeError(
                f"Unsupported audio type ({received}). Supported formats: {_SUPPORTED_HINTS}."
            )

        model = await self._ensure_model()
        try:
            return await asyncio.to_thread(self._run, model, audio, low_latency)
        except AudioDecodeError:
            raise
        except Exception as exc:
            logger.exception("Transcription failed")
            raise AudioDecodeError(
                "The audio could not be transcribed — it may be corrupt or in an "
                f"unsupported format. Please try a {_SUPPORTED_HINTS} file."
            ) from exc

    def _run(self, model: Any, audio: bytes, low_latency: bool = False) -> STTResponse:
        buffer = io.BytesIO(audio)
        buffer.name = "audio"

        try:
            segments_iter, info = model.transcribe(
                buffer,
                beam_size=1 if low_latency else self._settings.stt_beam_size,
                # Even in the low-latency path, trim the client's trailing
                # silence: without it greedy decoding occasionally suppresses a
                # short utterance as "no speech" and returns an empty string.
                vad_filter=True,
                vad_parameters={
                    "min_silence_duration_ms": 300 if low_latency else 500,
                    "speech_pad_ms": 100,
                },
                condition_on_previous_text=False,
                without_timestamps=low_latency,
                # Greedy decoding can loop on a noisy 2-3 s clip and burn tens
                # of seconds. Cap the tokens and penalise repeats so the live
                # socket always answers in bounded time.
                temperature=0.0,
                max_new_tokens=128,
                no_repeat_ngram_size=3,
                repetition_penalty=1.05,
                compression_ratio_threshold=2.4,
                log_prob_threshold=-1.0,
                no_speech_threshold=0.6,
            )
            segments = [
                STTSegment(
                    start=round(float(segment.start), 3),
                    end=round(float(segment.end), 3),
                    text=segment.text.strip(),
                )
                for segment in segments_iter
            ]
        except Exception as exc:
            logger.warning("Audio decoding/inference failed: %s", exc)
            raise AudioDecodeError(
                f"Could not decode the uploaded audio. Supported formats: {_SUPPORTED_HINTS}."
            ) from exc

        text = " ".join(segment.text for segment in segments if segment.text).strip()
        duration = float(getattr(info, "duration", 0.0) or 0.0)
        if duration <= 0.0 and segments:
            duration = segments[-1].end
        language = getattr(info, "language", None) or "unknown"
        probability = float(getattr(info, "language_probability", 0.0) or 0.0)

        return STTResponse(
            text=text,
            language=str(language),
            language_probability=round(probability, 3),
            duration=round(duration, 3),
            segments=segments,
        )


def _repo_id(repo_dir: Path) -> str:
    """Turn ``models--Systran--faster-whisper-small`` into ``Systran/...``."""
    parts = repo_dir.name.split("--")
    if len(parts) >= 3:
        return f"{parts[1]}/{parts[2]}"
    return repo_dir.name


def _complete_snapshot(repo_dir: Path) -> Path | None:
    """Return the newest snapshot that has a usable ``model.bin``."""
    snapshots = repo_dir / "snapshots"
    if not snapshots.is_dir():
        return None
    candidates = sorted(
        (path for path in snapshots.iterdir() if path.is_dir()),
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    )
    for snapshot in candidates:
        weights = snapshot / "model.bin"
        if weights.is_file() and weights.stat().st_size > 1_000_000:
            return snapshot
    return None


def _looks_like_audio(filename: str | None, content_type: str | None) -> bool:
    """Be permissive: browsers send odd MIME types for MediaRecorder blobs."""
    if content_type:
        content_type = content_type.lower()
        if content_type.startswith(_AUDIO_CONTENT_TYPES):
            return True
    if filename:
        suffix = Path(filename).suffix.lower().lstrip(".")
        if suffix in _AUDIO_EXTENSIONS:
            return True
    # No hints at all (e.g. curl -F with a raw stream): let PyAV try.
    return filename is None and content_type is None
