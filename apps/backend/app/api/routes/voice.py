"""Voice session: a short-lived ticket endpoint and the ``/ws/voice`` socket.

The socket speaks the frame contract in ``docs/voice-ws-contract.md``: JSON
headers with paired binary audio, ``turn_id`` on every turn, ``resume=1`` to skip
the greeting, and graceful degradation when the models are not installed (text
still works, audio simply does not arrive).

The live path is a duplex conversation:

* the browser streams 16-bit PCM as it speaks (``audio_start`` → binary frames →
  ``audio_commit``), so the server never waits for a file upload;
* the LLM is streamed and each completed sentence is synthesized immediately,
  so the caller hears the first sentence while the model writes the rest;
* every turn runs in a task, so an ``interrupt`` (barge-in) cancels the old
  generation instead of queuing behind it.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import hmac
import json
import logging
import re
import struct
import time
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from app.api.deps import DatabaseSessionDep, SettingsDep
from app.core.exceptions import SaathiError
from app.core.time import now_ist
from app.db.models import CallTranscript
from app.schemas.clinic import to_confirmation
from app.services import clinic, db
from app.services.agent import AgentReply, ReceptionistAgent

logger = logging.getLogger(__name__)

TICKET_TTL_SECONDS = 900
TRANSCRIPT_RETENTION_DAYS = 30
MAX_UTTERANCE_SECONDS = 30
MAX_UTTERANCE_BYTES = MAX_UTTERANCE_SECONDS * 48_000 * 2  # generous 48 kHz stereo
MIN_SAMPLE_RATE = 8_000
MAX_SAMPLE_RATE = 48_000

router = APIRouter(tags=["voice"])
ws_router = APIRouter()


# ---------------------------------------------------------------------------
# Tickets
# ---------------------------------------------------------------------------


class TicketRequest(BaseModel):
    city: str | None = None


def _sign(secret: str, payload: str) -> str:
    return hmac.new(secret.encode(), payload.encode(), hashlib.sha256).hexdigest()[:40]


def make_ticket(secret: str, patient_id: str, *, ttl: int = TICKET_TTL_SECONDS) -> tuple[str, datetime]:
    """``<patient_id>.<expiry>.<hmac>`` — short-lived proof the socket may open."""
    expiry = int(time.time()) + ttl
    payload = f"{patient_id}.{expiry}"
    return f"{payload}.{_sign(secret, payload)}", datetime.fromtimestamp(expiry, tz=UTC)


def verify_ticket(secret: str, ticket: str | None) -> str | None:
    """Return the patient id when the ticket is authentic and unexpired."""
    if not ticket:
        return None
    try:
        patient_id, expiry_text, signature = ticket.rsplit(".", 2)
        expiry = int(expiry_text)
    except (ValueError, AttributeError):
        return None
    if expiry < int(time.time()):
        return None
    if not hmac.compare_digest(signature, _sign(secret, f"{patient_id}.{expiry}")):
        return None
    return patient_id


@router.post(
    "/patients/{patient_id}/voice-ticket",
    summary="Mint a short-lived ticket for the voice socket",
)
async def create_ticket(
    patient_id: str,
    session: DatabaseSessionDep,
    settings: SettingsDep,
    payload: TicketRequest | None = None,
) -> dict[str, Any]:
    patient = await clinic.get_patient(session, patient_id)
    if payload and payload.city:
        patient.last_city = payload.city
    ticket, expires_at = make_ticket(settings.session_secret, patient_id)
    return {"ticket": ticket, "expires_at": expires_at.isoformat()}


# ---------------------------------------------------------------------------
# Socket plumbing
# ---------------------------------------------------------------------------


class _VoiceSender:
    """Serialize frames so a binary clip can never be paired with the wrong header."""

    def __init__(self, ws: WebSocket) -> None:
        self._ws = ws
        self._lock = asyncio.Lock()

    async def json(self, payload: dict[str, Any]) -> None:
        async with self._lock:
            await self._ws.send_text(json.dumps(payload, ensure_ascii=False))

    async def status(self, state: str, turn_id: str | None = None) -> None:
        frame: dict[str, Any] = {"type": "status", "state": state}
        if turn_id:
            frame["turn_id"] = turn_id
        await self.json(frame)

    async def audio(self, header: dict[str, Any], payload: bytes) -> None:
        """Send the metadata frame and its bytes under one lock."""
        async with self._lock:
            await self._ws.send_text(json.dumps(header, ensure_ascii=False))
            await self._ws.send_bytes(payload)


def _pcm16_wav(pcm: bytes, sample_rate: int) -> bytes:
    """Wrap little-endian mono PCM16 in a minimal WAV container."""
    if len(pcm) % 2:
        pcm = pcm[:-1]
    channels = 1
    bits = 16
    byte_rate = sample_rate * channels * bits // 8
    block_align = channels * bits // 8
    header = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE"
    header += b"fmt " + struct.pack(
        "<IHHIIHH", 16, 1, channels, sample_rate, byte_rate, block_align, bits
    )
    header += b"data" + struct.pack("<I", len(pcm))
    return header + pcm


_SENTENCE_RE = re.compile(r"[^.!?…।]+[.!?…।]+[\"')\]]*\s*|[^.!?…।]+$")


def split_sentences(text: str) -> list[str]:
    """Split a reply into speakable chunks, keeping punctuation for prosody."""
    return [part.strip() for part in _SENTENCE_RE.findall(text or "") if part.strip()]


class _SentenceStream:
    """Incrementally cut streamed model text into speakable TTS jobs.

    The first chunk is deliberately short (a clause, not a paragraph): Edge or
    Sarvam can synthesize 40 characters in a fraction of the time a 140-character
    sentence takes, so the caller hears Saathi start talking much sooner while
    the rest of the reply is still being generated.
    """

    def __init__(self, max_chars: int = 140, first_chars: int = 40) -> None:
        self._buffer = ""
        self._max_chars = max_chars
        self._first_chars = first_chars
        self._first_pending = True

    _ABBREVIATION_RE = re.compile(r"(?:Dr|Mr|Mrs|Ms|Prof|vs)\.$", re.IGNORECASE)
    _BOUNDARY_RE = re.compile(r"[.!?…।]+[\"')\]]*\s+")

    def _next_sentence_match(self) -> re.Match[str] | None:
        for match in self._BOUNDARY_RE.finditer(self._buffer):
            prefix = self._buffer[: match.start()]
            if match.group().startswith(".") and self._ABBREVIATION_RE.search(prefix + "."):
                continue
            return match
        return None

    def _cut_at_clause(self, limit: int) -> int:
        window = self._buffer[:limit]
        cut = max(window.rfind(", "), window.rfind("; "))
        if cut < 16:
            cut = window.rfind(" ")
            # "…mein Dr." is not a clause; step back to the previous word.
            if cut >= 0 and self._ABBREVIATION_RE.search(window[:cut]):
                cut = window.rfind(" ", 0, cut)
        return cut

    def feed(self, text: str) -> list[str]:
        self._buffer += text
        chunks: list[str] = []
        while True:
            match = self._next_sentence_match()
            if not match:
                break
            chunk = self._buffer[: match.end()].strip()
            self._buffer = self._buffer[match.end() :]
            if chunk:
                chunks.append(chunk)

        # Audio should not wait for a whole long sentence on the first clause.
        if not chunks and self._first_pending and len(self._buffer) >= self._first_chars:
            cut = self._cut_at_clause(self._first_chars)
            if cut >= 16:
                chunks.append(self._buffer[: cut + 1].strip())
                self._buffer = self._buffer[cut + 1 :]

        # A model that forgets punctuation must not delay audio forever.
        while len(self._buffer) > self._max_chars:
            cut = self._cut_at_clause(self._max_chars)
            if cut < 24:
                cut = self._max_chars - 1
            chunks.append(self._buffer[: cut + 1].strip())
            self._buffer = self._buffer[cut + 1 :]

        if chunks:
            self._first_pending = False
        return [chunk for chunk in chunks if chunk]

    def flush(self) -> list[str]:
        rest = self._buffer.strip()
        self._buffer = ""
        return [rest] if rest else []


async def _tts_worker(
    sender: _VoiceSender,
    tts: Any,
    queue: asyncio.Queue[str | None],
    turn_id: str,
) -> bool:
    """Synthesize and stream sentence chunks in order. Returns True if audio went out."""
    seq = 0
    spoke = False
    disabled = False

    while True:
        sentence = await queue.get()
        if sentence is None:
            break
        if disabled:
            continue
        try:
            async for piece, mime in tts.stream_synthesize(text=sentence):
                if not piece:
                    continue
                if not spoke:
                    await sender.status("speaking", turn_id)
                    spoke = True
                seq += 1
                await sender.audio(
                    {
                        "type": "audio_chunk",
                        "turn_id": turn_id,
                        "seq": seq,
                        "mime": mime,
                        "final": False,
                    },
                    piece,
                )
        except SaathiError as exc:
            logger.info("TTS unavailable for this turn: %s", exc.message)
            disabled = True
            continue
        except Exception:
            logger.exception("Unexpected TTS failure")
            disabled = True
            continue
        await sender.json({"type": "audio_segment_end", "turn_id": turn_id})
    return spoke


async def _speak_text(sender: _VoiceSender, tts: Any, text: str, turn_id: str) -> bool:
    """One-shot synthesis (greeting, deterministic fallback)."""
    try:
        rendered = await tts.synthesize(text=text)
    except SaathiError as exc:
        logger.info("TTS unavailable for this turn: %s", exc.message)
        return False
    except Exception:
        logger.exception("Unexpected TTS failure")
        return False

    await sender.audio(
        {
            "type": "audio_chunk",
            "turn_id": turn_id,
            "seq": 1,
            "mime": rendered.mime,
            "final": True,
        },
        rendered.audio,
    )
    await sender.json({"type": "audio_segment_end", "turn_id": turn_id})
    await sender.json({"type": "audio_end", "turn_id": turn_id})
    return True


# ---------------------------------------------------------------------------
# The socket
# ---------------------------------------------------------------------------


@ws_router.websocket("/ws/voice")
async def voice_socket(ws: WebSocket) -> None:
    await ws.accept()

    settings = ws.app.state.settings
    tts = ws.app.state.tts
    stt = ws.app.state.stt
    clinic_llm = getattr(ws.app.state, "clinic_llm", None)
    params = ws.query_params

    ticket_patient = verify_ticket(settings.session_secret, params.get("ticket"))
    patient_id = ticket_patient or params.get("patient_id")
    resume = params.get("resume") in {"1", "true", "yes"}

    if not patient_id:
        await ws.send_text(
            json.dumps(
                {"type": "error", "code": "patient_required", "message": "Start a session first."}
            )
        )
        await ws.close(code=1008)
        return

    history: list[dict[str, Any]] = []
    llm_context: dict[str, Any] = {}
    emergency_seen = False
    turn_count = 0
    sender = _VoiceSender(ws)

    audio = bytearray()
    audio_rate = 16_000
    audio_active = False
    turn_task: asyncio.Task[None] | None = None

    async def cancel_turn() -> None:
        nonlocal turn_task
        task, turn_task = turn_task, None
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task

    async def run_turn(text: str, lang: str) -> None:
        nonlocal emergency_seen
        emergency_seen |= await _run_turn(
            sender,
            agent,
            settings,
            tts,
            clinic_llm,
            text,
            lang,
            history,
            llm_context,
        )

    async def run_audio(payload: bytes, sample_rate: int) -> None:
        nonlocal turn_count
        turn_count += 1
        turn = uuid.uuid4().hex
        await sender.status("transcribing", turn)
        started = time.perf_counter()
        logger.info("STT started turn=%s bytes=%s rate=%s", turn, len(payload), sample_rate)
        wav = _pcm16_wav(payload, sample_rate)
        try:
            transcript = await stt.transcribe(
                wav,
                filename="utterance.wav",
                content_type="audio/wav",
                low_latency=True,
            )
        except SaathiError as exc:
            await sender.json({"type": "error", "code": exc.code, "message": exc.message})
            await sender.status("idle", turn)
            return
        except Exception:
            logger.exception("Streaming transcription failed")
            await sender.json(
                {
                    "type": "error",
                    "code": "transcription_failed",
                    "message": "I could not transcribe that. Please try again.",
                }
            )
            await sender.status("idle", turn)
            return

        logger.info(
            "STT finished turn=%s in %.0fms chars=%s",
            turn,
            (time.perf_counter() - started) * 1000,
            len((transcript.text or "").strip()),
        )
        cleaned = (transcript.text or "").strip()
        if not cleaned:
            # Greedy/no-timestamp decoding occasionally returns nothing on a
            # noisy short clip. One slower second pass is better than silence.
            logger.info("Empty low-latency transcript; retrying with the full decode")
            try:
                transcript = await stt.transcribe(
                    wav,
                    filename="utterance.wav",
                    content_type="audio/wav",
                    low_latency=False,
                )
                cleaned = (transcript.text or "").strip()
            except SaathiError:
                cleaned = ""
        if not cleaned:
            await sender.json(
                {
                    "type": "error",
                    "code": "empty_transcript",
                    "message": "I did not catch that. Please say it again.",
                }
            )
            await sender.status("idle", turn)
            return
        await run_turn(cleaned, transcript.language or "hi-en")

    async def greet() -> None:
        nonlocal turn_count
        turn_count += 1
        turn = uuid.uuid4().hex
        greeting = agent.greeting()
        history.append(
            {"role": "assistant", "text": greeting, "lang": "hi-en", "ts": now_ist().isoformat()}
        )
        await sender.status("speaking", turn)
        await sender.json(
            {"type": "assistant_message", "turn_id": turn, "text": greeting, "lang": "hi-en"}
        )
        await _speak_text(sender, tts, greeting, turn)
        await sender.status("idle", turn)

    try:
        async with db.session_scope() as session:
            patient = await clinic.get_patient(session, patient_id)
        agent = ReceptionistAgent(patient, is_postgres=not settings.is_sqlite)

        await sender.status("idle")
        if not resume:
            turn_task = asyncio.create_task(greet())

        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break

            chunk = message.get("bytes")
            if chunk is not None:
                if audio_active:
                    if len(audio) + len(chunk) > MAX_UTTERANCE_BYTES:
                        audio.clear()
                        audio_active = False
                        await sender.json(
                            {
                                "type": "error",
                                "code": "utterance_too_long",
                                "message": "That was a long one — please say it in a shorter sentence.",
                            }
                        )
                        await sender.status("idle")
                    else:
                        audio.extend(chunk)
                    continue

                # Legacy one-shot blob (curl / old clients): transcribe it as a turn.
                await cancel_turn()
                turn_task = asyncio.create_task(run_audio(chunk, audio_rate))
                continue

            raw = message.get("text")
            if not raw:
                continue
            try:
                frame = json.loads(raw)
            except json.JSONDecodeError:
                await sender.json(
                    {"type": "error", "code": "bad_frame", "message": "Malformed JSON frame."}
                )
                continue

            kind = frame.get("type")
            if kind == "audio_start":
                await cancel_turn()
                fmt = str(frame.get("format") or "pcm16").lower()
                if fmt not in {"pcm16", "pcm_s16le", "s16le"}:
                    await sender.json(
                        {
                            "type": "error",
                            "code": "unsupported_audio",
                            "message": f"Unsupported audio format: {fmt}",
                        }
                    )
                    continue
                try:
                    rate = int(frame.get("sample_rate") or 16_000)
                except (TypeError, ValueError):
                    rate = 16_000
                audio_rate = max(MIN_SAMPLE_RATE, min(MAX_SAMPLE_RATE, rate))
                audio.clear()
                audio_active = True

            elif kind == "audio_commit":
                payload = bytes(audio)
                audio.clear()
                audio_active = False
                if not payload:
                    await sender.status("idle")
                    continue
                await cancel_turn()
                turn_task = asyncio.create_task(run_audio(payload, audio_rate))

            elif kind == "audio_cancel":
                audio.clear()
                audio_active = False

            elif kind == "interrupt":
                audio.clear()
                audio_active = False
                await cancel_turn()
                await sender.status("idle", frame.get("turn_id"))

            elif kind == "text_input":
                text = (frame.get("text") or "").strip()
                if not text:
                    await sender.json(
                        {"type": "error", "code": "empty_text", "message": "Type something first."}
                    )
                    continue
                audio.clear()
                audio_active = False
                await cancel_turn()
                turn_task = asyncio.create_task(run_turn(text, "hi-en"))

            elif kind == "end_call":
                break

            else:
                await sender.json(
                    {
                        "type": "error",
                        "code": "unknown_frame",
                        "message": f"Unsupported frame: {kind}",
                    }
                )

    except WebSocketDisconnect:
        logger.info("Voice socket closed by client (patient=%s)", patient_id)
    except SaathiError as exc:
        with contextlib.suppress(Exception):
            await sender.json({"type": "error", "code": exc.code, "message": exc.message})
    except Exception:
        logger.exception("Voice socket failed")
        with contextlib.suppress(Exception):
            await sender.json(
                {"type": "error", "code": "socket_failed", "message": "Session ended."}
            )
    finally:
        await cancel_turn()
        if history:
            await _persist_transcript(patient_id, history, emergency_seen)
        logger.info("Voice session ended after %s turn(s)", turn_count)


async def _agent_stream(
    agent: ReceptionistAgent,
    session: Any,
    text: str,
    lang: str,
) -> AsyncIterator[dict[str, Any]]:
    """Deterministic replies have no tokens; expose the same event shape."""
    reply = await agent.respond(session, text, lang)
    for sentence in split_sentences(reply.message):
        yield {"type": "delta", "text": sentence + " "}
    yield {"type": "final", "reply": reply}


async def _run_turn(
    sender: _VoiceSender,
    agent: ReceptionistAgent,
    settings: Any,
    tts: Any,
    clinic_llm: Any,
    text: str,
    lang: str,
    history: list[dict[str, Any]],
    llm_context: dict[str, Any] | None = None,
) -> bool:
    """One agent turn: transcript → streamed reply → sentence-streamed speech."""
    turn = uuid.uuid4().hex
    history.append({"role": "user", "text": text, "lang": lang, "ts": now_ist().isoformat()})
    await sender.json({"type": "user_transcript", "turn_id": turn, "text": text, "lang": lang})
    await sender.status("thinking", turn)

    queue: asyncio.Queue[str | None] = asyncio.Queue()
    worker = asyncio.create_task(_tts_worker(sender, tts, queue, turn), name="saathi-tts")
    # Barge-in cancels this turn task; take the TTS worker down with it so no
    # stale sentence can arrive after the caller starts a new turn.
    current_task = asyncio.current_task()
    if current_task is not None:
        current_task.add_done_callback(lambda _: worker.cancel())
    sentences = _SentenceStream()
    full_text: list[str] = []
    reply: AgentReply | None = None
    last_delta_at = 0.0

    async def push_sentences(chunks: list[str]) -> None:
        for chunk in chunks:
            if chunk:
                await queue.put(chunk)

    try:
        async with db.session_scope() as session:
            if clinic_llm is not None and clinic_llm.configured:
                stream = clinic_llm.stream_reply(
                    session, agent.patient, text, lang, history, llm_context
                )
            else:
                stream = _agent_stream(agent, session, text, lang)

            async for event in stream:
                if event["type"] == "delta":
                    delta = str(event.get("text") or "")
                    if not delta:
                        continue
                    full_text.append(delta)
                    await push_sentences(sentences.feed(delta))
                    now = time.monotonic()
                    if now - last_delta_at > 0.08:
                        last_delta_at = now
                        await sender.json(
                            {
                                "type": "assistant_delta",
                                "turn_id": turn,
                                "text": "".join(full_text),
                            }
                        )
                elif event["type"] == "final":
                    reply = event["reply"]
    except asyncio.CancelledError:
        worker.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await worker
        raise
    except Exception:
        logger.exception("Streaming receptionist failed; falling back to the deterministic agent")
        if reply is None and not full_text:
            async with db.session_scope() as session:
                reply = await agent.respond(session, text, lang)
            full_text.append(reply.message)
            await push_sentences(sentences.feed(reply.message))
        elif reply is None:
            reply = AgentReply("".join(full_text).strip() or "Theek hai. Kuch aur chahiye?")

    await push_sentences(sentences.flush())
    await queue.put(None)
    spoke = await worker
    final_text = "".join(full_text).strip() or (reply.message if reply else "")
    if reply is None:
        reply = AgentReply(final_text or "Theek hai. Kuch aur chahiye?")
    reply = AgentReply(
        final_text or reply.message,
        booking=reply.booking,
        doctor=reply.doctor,
        emergency=reply.emergency,
        dial=reply.dial,
        state=reply.state,
    )

    history.append(
        {"role": "assistant", "text": reply.message, "lang": "hi-en", "ts": now_ist().isoformat()}
    )

    if reply.emergency:
        await sender.json(
            {
                "type": "emergency",
                "turn_id": turn,
                "text": reply.message,
                "dial": reply.dial or "108",
            }
        )
    if reply.booking and reply.doctor:
        confirmation = to_confirmation(reply.booking, reply.doctor)
        await sender.json(
            {
                "type": "booking_confirmed",
                "turn_id": turn,
                "booking": confirmation.model_dump(),
            }
        )

    await sender.json(
        {"type": "assistant_message", "turn_id": turn, "text": reply.message, "lang": "hi-en"}
    )
    if spoke:
        await sender.json({"type": "audio_end", "turn_id": turn})
    await sender.status("idle", turn)
    return bool(reply.emergency)


async def _persist_transcript(
    patient_id: str, history: list[dict[str, Any]], emergency: bool
) -> None:
    """Save the call so the doctor's "Patients & Calls" tab has something to show."""
    try:
        async with db.session_scope() as session:
            session.add(
                CallTranscript(
                    patient_id=patient_id,
                    messages=history,
                    summary=(history[-2]["text"][:280] if len(history) >= 2 else None),
                    emergency_triggered=emergency,
                    expires_at=datetime.now(UTC) + timedelta(days=TRANSCRIPT_RETENTION_DAYS),
                )
            )
    except Exception:
        logger.exception("Could not persist the call transcript")


__all__ = [
    "TICKET_TTL_SECONDS",
    "create_ticket",
    "make_ticket",
    "router",
    "split_sentences",
    "verify_ticket",
    "voice_socket",
    "ws_router",
]
