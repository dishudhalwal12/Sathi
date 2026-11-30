"""Async SQLAlchemy engine, session factory and conversation repositories.

The engine is process-wide and configured once from the lifespan handler. Every
unit of work goes through :func:`session_scope`, which commits on success and
rolls back on failure, so routes never have to manage transactions by hand.
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from sqlalchemy import delete, event, func, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import Settings
from app.core.exceptions import DatabaseUnavailableError
from app.db.models import Base, Message, utcnow
from app.db.models import Session as SessionRow

logger = logging.getLogger(__name__)

_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None
_ready = False


def is_ready() -> bool:
    """True once :func:`init_db` has created the schema successfully."""
    return _ready


def _ensure_sqlite_directory(url: str) -> None:
    """Create the parent folder for file-backed SQLite databases."""
    parsed = make_url(url)
    if parsed.get_backend_name() != "sqlite":
        return
    database = parsed.database
    if not database or database == ":memory:":
        return
    Path(database).expanduser().parent.mkdir(parents=True, exist_ok=True)


def _attach_sqlite_pragmas(engine: AsyncEngine) -> None:
    """Enable foreign keys (and WAL where supported) for SQLite connections."""

    @event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:  # type: ignore[no-untyped-def]
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
        except Exception:  # pragma: no cover - depends on sqlite build
            logger.debug("Could not apply all SQLite pragmas", exc_info=True)
        finally:
            cursor.close()


async def init_db(settings: Settings) -> None:
    """Create the engine, ensure tables exist and mark the DB ready."""
    global _engine, _session_factory, _ready

    if _engine is not None:
        return

    url = settings.resolved_database_url
    _ensure_sqlite_directory(url)
    engine = create_async_engine(url, echo=settings.debug, pool_pre_ping=True)
    if engine.url.get_backend_name() == "sqlite":
        _attach_sqlite_pragmas(engine)

    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
    except Exception:
        await engine.dispose()
        raise

    _engine = engine
    _session_factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    _ready = True
    logger.info("Database ready (%s)", url)


async def dispose_db() -> None:
    """Dispose of the engine; used on application shutdown."""
    global _engine, _session_factory, _ready

    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _session_factory = None
    _ready = False


@asynccontextmanager
async def session_scope() -> AsyncIterator[AsyncSession]:
    """Provide a transactional session: commit on success, roll back on error."""
    if _session_factory is None:
        raise DatabaseUnavailableError(
            "The conversation database is not initialised. Check the server logs and DATABASE_URL."
        )

    session = _session_factory()
    try:
        yield session
        await session.commit()
    except BaseException:
        await session.rollback()
        raise
    finally:
        await session.close()


# --- Repository helpers -----------------------------------------------------


async def create_session(db: AsyncSession, *, title: str | None = None) -> SessionRow:
    """Insert a new conversation session and return it."""
    record = SessionRow(title=(title or "").strip() or "New chat")
    db.add(record)
    await db.flush()
    return record


async def list_sessions(db: AsyncSession) -> list[tuple[SessionRow, int]]:
    """Return sessions newest-first together with their message counts."""
    statement = (
        select(SessionRow, func.count(Message.id))
        .outerjoin(Message, Message.session_id == SessionRow.id)
        .group_by(SessionRow.id)
        .order_by(SessionRow.updated_at.desc())
    )
    result = await db.execute(statement)
    return [(record, int(count)) for record, count in result.all()]


async def get_session(db: AsyncSession, session_id: str) -> SessionRow | None:
    """Fetch one session by id (``None`` when it does not exist)."""
    return await db.get(SessionRow, session_id)


async def list_messages(db: AsyncSession, session_id: str) -> list[Message]:
    """Return a session's messages in chronological order."""
    result = await db.execute(
        select(Message)
        .where(Message.session_id == session_id)
        .order_by(Message.created_at.asc(), Message.id.asc())
    )
    return list(result.scalars().all())


async def add_message(db: AsyncSession, *, session_id: str, role: str, content: str) -> Message:
    """Append a message and bump the session's ``updated_at`` timestamp."""
    message = Message(session_id=session_id, role=role, content=content)
    db.add(message)
    session = await db.get(SessionRow, session_id)
    if session is not None:
        session.updated_at = utcnow()
    await db.flush()
    return message


async def rename_session(db: AsyncSession, session_id: str, title: str) -> SessionRow | None:
    """Give a session a friendlier title (used for auto-titling)."""
    session = await db.get(SessionRow, session_id)
    if session is not None:
        session.title = title
        session.updated_at = utcnow()
    return session


async def delete_session(db: AsyncSession, session_id: str) -> bool:
    """Delete a session and its messages; returns False when it was missing."""
    session = await db.get(SessionRow, session_id)
    if session is None:
        return False
    await db.execute(delete(Message).where(Message.session_id == session_id))
    await db.delete(session)
    return True
