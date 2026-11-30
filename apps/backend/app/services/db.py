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
from typing import Any

from sqlalchemy import delete, event, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import StaticPool

from app.core.config import Settings
from app.core.exceptions import DatabaseUnavailableError
from app.db.models import Base, Message, utcnow
from app.db.models import Session as SessionRow

logger = logging.getLogger(__name__)

_engine: AsyncEngine | None = None
_session_factory: async_sessionmaker[AsyncSession] | None = None
_ready = False
_info: dict[str, Any] = {}

#: Tables that must exist on Postgres; created by ``database/init.sql``.
CLINIC_TABLES = ("patients", "doctors", "bookings", "call_transcripts")

#: Hosts that never need TLS (compose network, local dev).
_LOCAL_HOSTS = {"", "localhost", "127.0.0.1", "::1", "db", "postgres", "host.docker.internal"}


def mask_url(url: str) -> str:
    """Hide the password so a connection string is safe to log."""
    try:
        parsed = make_url(url)
        return str(parsed.set(password="***" if parsed.password else None))
    except (ArgumentError, ValueError, TypeError):  # pragma: no cover - defensive
        return "<unparseable database url>"


def engine_kwargs(settings: Settings) -> dict[str, Any]:
    """Pool + driver options, tuned for both SQLite dev and hosted Postgres.

    Supabase's transaction pooler (port 6543) multiplexes sessions and therefore
    cannot use asyncpg's prepared-statement cache — the classic
    ``DuplicatePreparedStatementError``. Detected automatically; override with
    ``DB_STATEMENT_CACHE_SIZE``. TLS is required for remote hosts by default.
    """
    if settings.is_sqlite:
        url = make_url(settings.resolved_database_url)
        if not url.database or url.database == ":memory:":
            # One shared connection, or every checkout would get a fresh empty DB.
            return {"poolclass": StaticPool, "connect_args": {"check_same_thread": False}}
        return {}

    parsed = make_url(settings.resolved_database_url)
    kwargs: dict[str, Any] = {
        "pool_size": settings.db_pool_size,
        "max_overflow": settings.db_max_overflow,
    }

    connect_args: dict[str, Any] = {}
    cache_size = settings.db_statement_cache_size
    if cache_size is not None:
        connect_args["statement_cache_size"] = cache_size
    elif settings.is_pooled_database:
        connect_args["statement_cache_size"] = 0

    ssl_mode = settings.db_ssl
    if ssl_mode is None:
        host = (parsed.host or "").lower()
        ssl_mode = "require" if host not in _LOCAL_HOSTS and "." in host else None
    if ssl_mode:
        connect_args["ssl"] = ssl_mode

    if connect_args:
        kwargs["connect_args"] = connect_args
    return kwargs


async def missing_clinic_tables(engine: AsyncEngine) -> list[str]:
    """Clinic tables absent from the connected Postgres schema."""
    async with engine.connect() as connection:
        result = await connection.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = current_schema()"
            )
        )
        existing = {row[0] for row in result}
    return [table for table in CLINIC_TABLES if table not in existing]


def is_ready() -> bool:
    """True once :func:`init_db` has created the schema successfully."""
    return _ready


def info() -> dict[str, Any]:
    """Startup snapshot: backend, readiness and clinic-schema presence.

    Cheap enough to serve from ``/api/health`` on every probe: it is computed once
    during startup, never per request.
    """
    return dict(_info)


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
    """Create the engine and make sure the schema is usable.

    SQLite (local dev) gets ``create_all``. Postgres deliberately does **not**:
    ``database/init.sql`` owns that schema, and silently creating tables would
    hide a half-applied migration. A missing table is logged loudly instead.
    """
    global _engine, _session_factory, _ready

    if _engine is not None:
        return

    url = settings.resolved_database_url
    _ensure_sqlite_directory(url)
    engine = create_async_engine(url, echo=settings.debug, pool_pre_ping=True, **engine_kwargs(settings))
    if settings.is_sqlite:
        _attach_sqlite_pragmas(engine)

    backend = "sqlite" if settings.is_sqlite else make_url(url).get_backend_name()
    missing: list[str] = []
    try:
        if settings.is_sqlite:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)
        else:
            missing = await missing_clinic_tables(engine)
            if missing:
                logger.warning(
                    "Database is reachable but missing tables: %s — run database/init.sql "
                    "(Supabase SQL editor, or the compose db service on first boot).",
                    ", ".join(missing),
                )
    except Exception:
        await engine.dispose()
        raise

    _engine = engine
    _session_factory = async_sessionmaker(engine, expire_on_commit=False, autoflush=False)
    _ready = True
    _info.clear()
    _info.update(
        {
            "backend": backend,
            "ready": True,
            "clinic_ready": not missing,
            "missing_tables": missing,
        }
    )
    logger.info("Database ready (%s)", mask_url(url))


async def dispose_db() -> None:
    """Dispose of the engine; used on application shutdown."""
    global _engine, _session_factory, _ready

    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _session_factory = None
    _ready = False
    _info.clear()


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
