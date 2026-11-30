"""Conversation session and history endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status

from app.api.deps import DatabaseSessionDep
from app.db.models import Session as SessionRow
from app.schemas.session import MessageOut, SessionCreate, SessionOut
from app.services import db as repo

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _to_session_out(record: SessionRow, message_count: int) -> SessionOut:
    return SessionOut(
        id=record.id,
        title=record.title,
        created_at=record.created_at,
        updated_at=record.updated_at,
        message_count=message_count,
    )


@router.post(
    "",
    response_model=SessionOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a conversation session",
)
async def create_session(
    session: DatabaseSessionDep,
    payload: SessionCreate | None = None,
) -> SessionOut:
    """Create a session; the body (with an optional title) may be omitted."""
    record = await repo.create_session(session, title=payload.title if payload else None)
    return _to_session_out(record, 0)


@router.get("", response_model=list[SessionOut], summary="List conversation sessions")
async def list_sessions(session: DatabaseSessionDep) -> list[SessionOut]:
    """Return sessions newest-first with their message counts."""
    rows = await repo.list_sessions(session)
    return [_to_session_out(record, count) for record, count in rows]


@router.get(
    "/{session_id}/messages",
    response_model=list[MessageOut],
    summary="Fetch a session's message history",
)
async def get_messages(session_id: str, session: DatabaseSessionDep) -> list[MessageOut]:
    if await repo.get_session(session, session_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session '{session_id}' was not found.",
        )
    messages = await repo.list_messages(session, session_id)
    return [MessageOut.model_validate(message) for message in messages]


@router.delete(
    "/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a session and its history",
)
async def delete_session(session_id: str, session: DatabaseSessionDep) -> None:
    if not await repo.delete_session(session, session_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session '{session_id}' was not found.",
        )
