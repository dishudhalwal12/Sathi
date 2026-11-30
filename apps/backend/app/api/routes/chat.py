"""Chat endpoints: Server-Sent Events over HTTP and a WebSocket transport.

Both transports share :class:`~app.services.llm.LLMService` and emit the same
JSON events — ``{"type": "token", "text": ...}``, then
``{"type": "done", "message_id": ...}`` (or ``{"type": "error", ...}``).
Persistence only happens when the client supplies a ``session_id``.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections.abc import AsyncIterator

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from app.api.deps import LLMServiceDep
from app.core.exceptions import NotFoundError, SaathiError
from app.db.models import Message
from app.schemas.chat import (
    ChatEvent,
    ChatMessage,
    ChatRequest,
    DoneEvent,
    ErrorEvent,
    TokenEvent,
    WSUserMessage,
)
from app.services import db as repo
from app.services.llm import LLMService

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])

SSE_HEADERS = {
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",  # disable nginx buffering so curl -N streams live
}
ASSISTANT_ERROR_MESSAGE = "Something went wrong while generating a reply. Please try again."

#: Placeholder titles replaced by the first user message.
_AUTO_TITLES = {"", "new chat", "naya saathi", "untitled"}


def _event_payload(event: ChatEvent) -> dict[str, str]:
    """Serialize an event, omitting unset optional fields."""
    return event.model_dump(exclude_none=True)


def _sse_message(payload: dict[str, str]) -> str:
    """Format one Server-Sent Event frame (UTF-8 preserved for Hindi text)."""
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _derive_title(text: str) -> str:
    single_line = " ".join(text.split())
    return f"{single_line[:60]}…" if len(single_line) > 60 else single_line


async def _prepare_turn(session_id: str | None, user_text: str) -> None:
    """Persist the user message and auto-title the session when appropriate.

    Opens its own transaction so writes are committed *before* the reply starts
    streaming (a request-scoped session would outlive the response object).
    """
    if session_id is None:
        return
    async with repo.session_scope() as db:
        record = await repo.get_session(db, session_id)
        if record is None:
            raise NotFoundError(
                f"Session '{session_id}' was not found. Create one with POST /api/sessions "
                "or omit session_id."
            )
        await repo.add_message(db, session_id=session_id, role="user", content=user_text)
        if record.title.strip().lower() in _AUTO_TITLES:
            await repo.rename_session(db, session_id, _derive_title(user_text))


async def _persist_assistant(session_id: str | None, text: str) -> str | None:
    """Store the completed assistant reply; best-effort (never breaks the stream)."""
    if session_id is None or not text.strip():
        return None
    try:
        async with repo.session_scope() as db:
            message: Message = await repo.add_message(
                db, session_id=session_id, role="assistant", content=text.strip()
            )
            return message.id
    except Exception:
        logger.exception("Failed to persist the assistant reply for session %s", session_id)
        return None


# --- SSE -------------------------------------------------------------------


@router.post(
    "/chat",
    response_class=StreamingResponse,
    summary="Stream a companion reply (Server-Sent Events)",
    responses={
        200: {
            "content": {"text/event-stream": {}},
            "description": "SSE stream of token/done/error events",
        },
        404: {"description": "The requested session does not exist"},
        503: {"description": "The database is unavailable"},
    },
)
async def chat(
    payload: ChatRequest,
    llm: LLMServiceDep,
) -> StreamingResponse:
    """Stream a reply for the last user message.

    When ``OPENROUTER_API_KEY`` is unset this still streams a friendly bilingual
    demo reply so the product is never dead.
    """
    await _prepare_turn(payload.session_id, payload.messages[-1].content)
    return StreamingResponse(
        _event_stream(llm, payload),
        media_type="text/event-stream",
        headers=SSE_HEADERS,
    )


async def _event_stream(llm: LLMService, payload: ChatRequest) -> AsyncIterator[str]:
    reply_parts: list[str] = []
    try:
        async for event in llm.stream_chat(payload.messages):
            if isinstance(event, TokenEvent):
                reply_parts.append(event.text)
            elif isinstance(event, DoneEvent) and payload.session_id:
                message_id = await _persist_assistant(payload.session_id, "".join(reply_parts))
                event = DoneEvent(message_id=message_id)
            yield _sse_message(_event_payload(event))
    except asyncio.CancelledError:
        logger.info("SSE client disconnected (session=%s)", payload.session_id)
        raise
    except Exception:
        logger.exception("Chat streaming failed")
        yield _sse_message(_event_payload(ErrorEvent(message=ASSISTANT_ERROR_MESSAGE)))


# --- WebSocket -------------------------------------------------------------


@router.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket) -> None:
    """Bidirectional chat: send ``{"type":"user","text":"..."}`` per turn."""
    await websocket.accept()
    llm: LLMService = websocket.app.state.llm
    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                await websocket.send_json(_event_payload(ErrorEvent(message="Invalid JSON payload.")))
                continue

            if isinstance(data, dict) and data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            try:
                message = WSUserMessage.model_validate(data)
            except ValidationError:
                await websocket.send_json(
                    _event_payload(
                        ErrorEvent(message='Expected {"type":"user","text":"..."} with non-empty text.')
                    )
                )
                continue

            await _handle_ws_turn(websocket, llm, message)
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected")
    except Exception:
        logger.debug("WebSocket closed unexpectedly", exc_info=True)
    finally:
        with contextlib.suppress(Exception):
            await websocket.close()


async def _handle_ws_turn(websocket: WebSocket, llm: LLMService, message: WSUserMessage) -> None:
    try:
        await _prepare_turn(message.session_id, message.text)
    except SaathiError as exc:
        await websocket.send_json(_event_payload(ErrorEvent(message=exc.message)))
        return

    reply_parts: list[str] = []
    try:
        async for event in llm.stream_chat([ChatMessage(role="user", content=message.text)]):
            if isinstance(event, TokenEvent):
                reply_parts.append(event.text)
            elif isinstance(event, DoneEvent) and message.session_id:
                message_id = await _persist_assistant(message.session_id, "".join(reply_parts))
                event = DoneEvent(message_id=message_id)
            await websocket.send_json(_event_payload(event))
    except WebSocketDisconnect:
        raise
    except Exception:
        logger.exception("WebSocket chat streaming failed")
        with contextlib.suppress(Exception):
            await websocket.send_json(_event_payload(ErrorEvent(message=ASSISTANT_ERROR_MESSAGE)))
