"""Aggregated ``/api`` router."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.routes import (
    chat,
    checkin,
    config,
    doctors,
    health,
    patients,
    sessions,
    stt,
    tts,
    voice,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(config.router)
api_router.include_router(patients.router)
api_router.include_router(doctors.router)
api_router.include_router(checkin.router)
api_router.include_router(voice.router)
api_router.include_router(sessions.router)
api_router.include_router(chat.router)
api_router.include_router(stt.router)
api_router.include_router(tts.router)

__all__ = ["api_router"]
