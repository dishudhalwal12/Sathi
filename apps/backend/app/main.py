"""FastAPI application factory and lifespan wiring.

Startup is deliberately non-blocking for expensive work: the database schema is
created synchronously (fast) and the ML models are warmed in background tasks so
``uvicorn`` starts serving immediately. Any model failure degrades to a 503 on
the affected endpoint while ``/api/health`` keeps answering.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import delete, func

from app import __version__
from app.api.router import api_router
from app.api.routes.voice import ws_router as voice_router
from app.core.config import Settings, get_settings
from app.core.exceptions import SaathiError
from app.core.logging import configure_logging
from app.db.models import CallTranscript
from app.services import db
from app.services.clinic_llm import ClinicLLMService
from app.services.llm import LLMService
from app.services.stt import STTService
from app.services.tts import TTSService

logger = logging.getLogger(__name__)

API_DESCRIPTION = """
Backend for **Saathi**, a bilingual (Hindi/English) voice companion.

- `POST /api/chat` streams replies as Server-Sent Events.
- `WS /api/ws/chat` carries the same token/done/error events over a WebSocket.
- `POST /api/stt` transcribes speech (faster-whisper + Silero VAD).
- `POST /api/tts` returns Kokoro-generated WAV audio.
- Sessions and messages are persisted in SQLite by default.

When `OPENROUTER_API_KEY` is not configured the chat endpoints still stream a
friendly canned reply so demos never break.
"""


async def _warm_service(name: str, service: STTService | TTSService) -> None:
    """Load a model in the background; failures are logged, never fatal."""
    try:
        await service.warm()
        logger.info("%s warm-up complete", name)
    except SaathiError as exc:
        logger.warning("%s warm-up skipped: %s", name, exc.message)
    except asyncio.CancelledError:
        raise
    except Exception:
        logger.exception("Unexpected error while warming %s", name)


PURGE_INTERVAL_S = 6 * 60 * 60


async def _purge_expired_transcripts() -> None:
    """Honour the 30-day retention promise shown in the patient UI."""
    while True:
        try:
            async with db.session_scope() as session:
                result = await session.execute(
                    delete(CallTranscript).where(
                        CallTranscript.expires_at.is_not(None),
                        CallTranscript.expires_at < func.now(),
                    )
                )
                if result.rowcount:
                    logger.info("Purged %s expired call transcript(s)", result.rowcount)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Transcript retention purge failed; will retry")
        await asyncio.sleep(PURGE_INTERVAL_S)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings: Settings = app.state.settings
    configure_logging(settings)
    logger.info(
        "Starting %s v%s (%s, llm_configured=%s)",
        settings.app_name,
        settings.app_version,
        settings.environment,
        settings.llm_configured,
    )

    # 1) Database first so session endpoints work immediately.
    app.state.db_ready = False
    try:
        await db.init_db(settings)
        app.state.db_ready = True
    except Exception:
        logger.exception("Database initialisation failed; session endpoints will return 503")

    # 2) Services (lazy model loading).
    app.state.llm = LLMService(settings)
    app.state.clinic_llm = ClinicLLMService(settings)
    app.state.stt = STTService(settings)
    app.state.tts = TTSService(settings)

    # 3) Optional background warm-up — never blocks startup.
    warm_tasks: list[asyncio.Task[None]] = []
    if settings.warm_models:
        warm_tasks = [
            asyncio.create_task(_warm_service("stt", app.state.stt), name="warm-stt"),
            asyncio.create_task(_warm_service("tts", app.state.tts), name="warm-tts"),
        ]

    purge_task = asyncio.create_task(_purge_expired_transcripts(), name="transcript-purge")

    try:
        yield
    finally:
        purge_task.cancel()
        for task in warm_tasks:
            task.cancel()
        if warm_tasks:
            await asyncio.gather(*warm_tasks, return_exceptions=True)
        await asyncio.gather(purge_task, return_exceptions=True)
        await db.dispose_db()
        logger.info("Shutdown complete")


async def _saathi_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """Render domain errors as ``{"detail": ..., "code": ...}``."""
    assert isinstance(exc, SaathiError)
    logger.warning("%s %s -> %s: %s", request.method, request.url.path, exc.status_code, exc.message)
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.message, "code": exc.code},
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the FastAPI application (factory keeps tests isolated)."""
    settings = settings or get_settings()
    configure_logging(settings)

    app = FastAPI(
        title="Saathi API",
        version=__version__,
        description=API_DESCRIPTION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )
    app.state.settings = settings

    origins = settings.cors_origins_list
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials="*" not in origins,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-TTS-Voice", "X-TTS-Sample-Rate", "X-TTS-Text-Truncated"],
        max_age=600,
    )

    app.add_exception_handler(SaathiError, _saathi_error_handler)  # type: ignore[arg-type]

    @app.get("/", include_in_schema=False)
    async def root() -> dict[str, str]:
        return {
            "app": settings.app_name,
            "version": __version__,
            "api": settings.api_prefix,
            "docs": "/docs",
        }

    app.include_router(api_router, prefix=settings.api_prefix)
    # The voice socket lives at the root (``/ws/voice``), not under ``/api`` — the
    # browser client derives it from NEXT_PUBLIC_WS_URL.
    app.include_router(voice_router)
    return app


app = create_app()

__all__ = ["app", "create_app", "lifespan"]
