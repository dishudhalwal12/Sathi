"""Chat request/response models and the streaming event contract."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

ChatRole = Literal["user", "assistant"]


class ChatMessage(BaseModel):
    """One turn of the conversation supplied by the client."""

    role: ChatRole
    content: str = Field(min_length=1, max_length=8000)

    @field_validator("content")
    @classmethod
    def _require_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message content must not be blank.")
        return value


class ChatRequest(BaseModel):
    """``POST /api/chat`` body.

    History is client-owned; the server prepends the Saathi system prompt and
    only persists turns when a ``session_id`` is supplied.
    """

    session_id: str | None = Field(default=None, max_length=64)
    messages: list[ChatMessage] = Field(min_length=1, max_length=60)

    @field_validator("messages")
    @classmethod
    def _last_message_is_user(cls, messages: list[ChatMessage]) -> list[ChatMessage]:
        if messages and messages[-1].role != "user":
            raise ValueError("The last message must come from the user.")
        return messages


class TokenEvent(BaseModel):
    """A streamed chunk of assistant text."""

    type: Literal["token"] = "token"
    text: str


class DoneEvent(BaseModel):
    """End of a reply; ``message_id`` is set when the turn was persisted."""

    type: Literal["done"] = "done"
    message_id: str | None = None


class ErrorEvent(BaseModel):
    """A user-displayable error that terminated the stream."""

    type: Literal["error"] = "error"
    message: str


#: Every event the chat transports (SSE and WebSocket) can emit.
ChatEvent = TokenEvent | DoneEvent | ErrorEvent


class WSUserMessage(BaseModel):
    """Message a WebSocket client sends on ``/api/ws/chat``."""

    type: Literal["user"] = "user"
    text: str = Field(min_length=1, max_length=8000)
    session_id: str | None = Field(default=None, max_length=64)

    @field_validator("text")
    @classmethod
    def _require_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Text must not be blank.")
        return value
