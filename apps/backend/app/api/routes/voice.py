"""Voice session: a short-lived ticket endpoint and the ``/ws/voice`` socket.

The socket speaks the frame contract in ``docs/voice-ws-contract.md``: JSON
headers with paired binary audio, ``turn_id`` on every turn, ``resume=1`` to skip
the greeting, and graceful degradation when the models are not installed (text
still works, audio simply does not arrive).
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import time
import uuid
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
from app.services.agent import ReceptionistAgent

logger = logging.getLogger(__name__)

TICKET_TTL_SECONDS = 900
TRANSCRIPT_RETENTION_DAYS = 30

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
    """``<patient_id>.<expiry>.<hmac>`` â€” short-lived proof the socket may open."""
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
# Socket helpers
# ---------------------------------------------------------------------------


async def _send(ws: WebSocket, payload: dict[str, Any]) -> None:
    await ws.send_text(json.dumps(payload, ensure_ascii=False))


async def _status(ws: WebSocket, state: str, turn_id: str | None = None) -> None:
    frame: dict[str, Any] = {"type": "status", "state": state}
    if turn_id:
        frame["turn_id"] = turn_id
    await _send(ws, frame)


async def _speak(ws: WebSocket, tts: Any, text: str, turn_id: str) -> bool:
    """Synthesize and stream one audio chunk; False when TTS is unavailable."""
    try:
        rendered = await tts.synthesize(text=text)
    except SaathiError as exc:
        logger.info("TTS unavailable for this turn: %s", exc.message)
        return False
    except Exception:
        logger.exception("Unexpected TTS failure")
        return False

    await _send(
        ws,
        {
            "type": "audio_chunk",
            "turn_id": turn_id,
            "seq": 1,
            "mime": rendered.mime,
            "final": True,
        },
    )
    await ws.send_bytes(rendered.audio)
    await _send(ws, {"type": "audio_end", "turn_id": turn_id})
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
    params = ws.query_params

    ticket_patient = verify_ticket(settings.session_secret, params.get("ticket"))
    patient_id = ticket_patient or params.get("patient_id")
    resume = params.get("resume") in {"1", "true", "yes"}

    if not patient_id:
        await _send(
            ws,
            {"type": "error", "code": "patient_required", "message": "Start a session first."},
        )
        await ws.close(code=1008)
        return

    history: list[dict[str, Any]] = []
    llm_context: dict[str, Any] = {}
    emergency_seen = False
    agent: ReceptionistAgent | None = None
    turn_count = 0

    try:
        async with db.session_scope() as session:
            patient = await clinic.get_patient(session, patient_id)
        agent = ReceptionistAgent(patient, is_postgres=not settings.is_sqlite)

        await _status(ws, "idle")
        if not resume:
            turn = uuid.uuid4().hex
            greeting = agent.greeting()
            history.append({"role": "assistant", "text": greeting, "lang": "hi-en", "ts": now_ist().isoformat()})
            await _status(ws, "speaking", turn)
            await _send(
                ws, {"type": "assistant_message", "turn_id": turn, "text": greeting, "lang": "hi-en"}
            )
            await _speak(ws, tts, greeting, turn)
            await _status(ws, "idle", turn)

        while True:
            message = await ws.receive()
            if message["type"] == "websocket.disconnect":
                break

            audio = message.get("bytes")
            if audio is not None:
                turn_count += 1
                turn = uuid.uuid4().hex
                await _status(ws, "transcribing", turn)
                try:
                    transcript = await stt.transcribe(
                        audio, filename="utterance.webm", content_type="audio/webm"
                    )
                except SaathiError as exc:
                    await _send(ws, {"type": "error", "code": exc.code, "message": exc.message})
                    await _status(ws, "idle", turn)
                    continue
                if not (transcript.text or "").strip():
                    await _send(
                        ws,
                        {"type": "error", "code": "empty_transcript", "message": "I did not catch that."},
                    )
                    await _status(ws, "idle", turn)
                    continue
                emergency_seen |= await _run_turn(
                    ws,
                    agent,
                    settings,
                    tts,
                    transcript.text,
                    transcript.language or "hi-en",
                    history,
                    llm_context,
                )
                continue

            raw = message.get("text")
            if not raw:
                continue
            try:
                frame = json.loads(raw)
            except json.JSONDecodeError:
                await _send(ws, {"type": "error", "code": "bad_frame", "message": "Malformed JSON frame."})
                continue

            kind = frame.get("type")
            if kind == "text_input":
                text = (frame.get("text") or "").strip()
                if not text:
                    await _send(ws, {"type": "error", "code": "empty_text", "message": "Type something first."})
                    continue
                emergency_seen |= await _run_turn(
                    ws, agent, settings, tts, text, "hi-en", history, llm_context
                )
            elif kind == "interrupt":
                await _status(ws, "idle", frame.get("turn_id"))
            elif kind == "end_call":
                break
            else:
                await _send(
                    ws,
                    {"type": "error", "code": "unknown_frame", "message": f"Unsupported frame: {kind}"},
                )

    except WebSocketDisconnect:
        logger.info("Voice socket closed by client (patient=%s)", patient_id)
    except SaathiError as exc:
        try:
            await _send(ws, {"type": "error", "code": exc.code, "message": exc.message})
        except Exception:
            logger.debug("Could not deliver the error frame", exc_info=True)
    except Exception:
        logger.exception("Voice socket failed")
        try:
            await _send(ws, {"type": "error", "code": "socket_failed", "message": "Session ended."})
        except Exception:
            logger.debug("Could not deliver the failure frame", exc_info=True)
    finally:
        if history:
            await _persist_transcript(patient_id, history, emergency_seen)
        logger.info("Voice session ended after %s turn(s)", turn_count)


async def _run_turn(
    ws: WebSocket,
    agent: ReceptionistAgent,
    settings: Any,
    tts: Any,
    text: str,
    lang: str,
    history: list[dict[str, Any]],
    llm_context: dict[str, Any] | None = None,
) -> bool:
    """One agent turn: transcript â†’ booking/emergency â†’ speech. Returns emergency flag."""
    turn = uuid.uuid4().hex
    history.append({"role": "user", "text": text, "lang": lang, "ts": now_ist().isoformat()})
    await _send(ws, {"type": "user_transcript", "turn_id": turn, "text": text, "lang": lang})
    await _status(ws, "thinking", turn)

    async with db.session_scope() as session:
        clinic_llm = getattr(ws.app.state, "clinic_llm", None)
        if clinic_llm is not None and clinic_llm.configured:
            try:
                reply = await clinic_llm.respond(
                    session, agent.patient, text, lang, history, llm_context
                )
            except Exception:
                logger.exception("LLM receptionist failed; using the deterministic agent")
                reply = await agent.respond(session, text, lang)
        else:
            reply = await agent.respond(session, text, lang)
        confirmation = (
            to_confirmation(reply.booking, reply.doctor) if reply.booking and reply.doctor else None
        )

    history.append(
        {"role": "assistant", "text": reply.message, "lang": "hi-en", "ts": now_ist().isoformat()}
    )

    if reply.emergency:
        await _send(
            ws,
            {
                "type": "emergency",
                "turn_id": turn,
                "text": reply.message,
                "dial": reply.dial or "108",
            },
        )
    if confirmation is not None:
        await _send(
            ws,
            {"type": "booking_confirmed", "turn_id": turn, "booking": confirmation.model_dump()},
        )

    await _send(
        ws, {"type": "assistant_message", "turn_id": turn, "text": reply.message, "lang": "hi-en"}
    )
    await _status(ws, "speaking", turn)
    await _speak(ws, tts, reply.message, turn)
    await _status(ws, "idle", turn)
    return reply.emergency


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
    "verify_ticket",
    "voice_socket",
    "ws_router",
]

