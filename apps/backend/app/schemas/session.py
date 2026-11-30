"""Conversation session and message schemas."""

from __future__ import annotations

from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


def as_utc(value: datetime) -> datetime:
    """SQLite returns naive datetimes; treat them as UTC for JSON output."""
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class SessionCreate(BaseModel):
    """Body for ``POST /api/sessions``; both fields are optional."""

    title: str | None = Field(default=None, max_length=200)

    @field_validator("title")
    @classmethod
    def _clean_title(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = " ".join(value.split())
        return value or None


class SessionOut(BaseModel):
    """A conversation session as returned to the PWA."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    created_at: datetime
    updated_at: datetime
    message_count: int = 0

    @field_validator("created_at", "updated_at")
    @classmethod
    def _normalise_datetime(cls, value: datetime) -> datetime:
        return as_utc(value)


class MessageOut(BaseModel):
    """A single persisted chat message."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    session_id: str
    role: str
    content: str
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _normalise_datetime(cls, value: datetime) -> datetime:
        return as_utc(value)
