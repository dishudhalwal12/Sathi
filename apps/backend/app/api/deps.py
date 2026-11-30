"""FastAPI dependencies shared by the routers.

Services are created in the lifespan handler and stored on ``app.state`` so they
are singletons without module-level global state that tests cannot reset.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.exceptions import DatabaseUnavailableError
from app.services import db
from app.services.llm import LLMService
from app.services.stt import STTService
from app.services.tts import TTSService


def settings_dep(request: Request) -> Settings:
    """Settings the app was created with (supports factory-based tests)."""
    return request.app.state.settings


def llm_service(request: Request) -> LLMService:
    """The lifespan-created LLM service."""
    return request.app.state.llm


def stt_service(request: Request) -> STTService:
    """The lifespan-created speech-to-text service."""
    return request.app.state.stt


def tts_service(request: Request) -> TTSService:
    """The lifespan-created text-to-speech service."""
    return request.app.state.tts


def db_ready(request: Request) -> bool:
    """True when the conversation database initialised successfully."""
    return bool(getattr(request.app.state, "db_ready", False))


async def db_session(request: Request) -> AsyncIterator[AsyncSession]:
    """Transactional database session for a single request."""
    if not db_ready(request):
        raise DatabaseUnavailableError(
            "The conversation database is unavailable. Check DATABASE_URL and the server logs."
        )
    async with db.session_scope() as session:
        yield session


# Annotated aliases keep the routers declarative and satisfy lint rules that
# flag function calls in argument defaults (B008).
SettingsDep = Annotated[Settings, Depends(settings_dep)]
LLMServiceDep = Annotated[LLMService, Depends(llm_service)]
STTServiceDep = Annotated[STTService, Depends(stt_service)]
TTSServiceDep = Annotated[TTSService, Depends(tts_service)]
DatabaseReadyDep = Annotated[bool, Depends(db_ready)]
DatabaseSessionDep = Annotated[AsyncSession, Depends(db_session)]
