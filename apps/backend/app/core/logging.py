"""Logging setup shared by the API and the CLI entry point."""

from __future__ import annotations

import logging
import sys

from app.core.config import Settings

_FORMAT = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"
_DATE_FORMAT = "%H:%M:%S"

# Third-party libraries that are chatty at INFO level during model loading.
_NOISY_LOGGERS = (
    "httpx",
    "httpcore",
    "huggingface_hub",
    "urllib3",
    "multipart",
    "onnxruntime",
)


def configure_logging(settings: Settings) -> None:
    """Configure root logging once, without overriding uvicorn's own handlers."""
    level = getattr(logging, settings.log_level, logging.INFO)
    root = logging.getLogger()
    if not root.handlers:
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(logging.Formatter(_FORMAT, datefmt=_DATE_FORMAT))
        root.addHandler(handler)
    root.setLevel(level)

    for name in _NOISY_LOGGERS:
        logging.getLogger(name).setLevel(max(level, logging.WARNING))
    logging.getLogger("app").setLevel(logging.DEBUG if settings.debug else level)
