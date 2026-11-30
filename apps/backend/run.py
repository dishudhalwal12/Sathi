"""Uvicorn entry point: ``python run.py``.

Host/port come from ``HOST`` / ``PORT`` (defaults ``0.0.0.0:8000``); ``DEBUG``
enables auto-reload for local development.
"""

from __future__ import annotations

import uvicorn

from app.core.config import get_settings


def main() -> None:
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.debug,
        log_level=settings.log_level.lower(),
    )


if __name__ == "__main__":
    main()
