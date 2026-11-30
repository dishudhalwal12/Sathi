"""Domain errors rendered as consistent, actionable JSON error bodies."""

from __future__ import annotations


class SaathiError(Exception):
    """Base class for expected, user-facing API errors.

    The handler installed in :mod:`app.main` turns these into
    ``{"detail": ..., "code": ...}`` responses so the PWA always has something
    human-readable to show.
    """

    status_code: int = 500
    code: str = "internal_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class ModelUnavailableError(SaathiError):
    """A model file or ML runtime is missing; the endpoint cannot run."""

    status_code = 503
    code = "model_unavailable"


class DatabaseUnavailableError(SaathiError):
    """The conversation database failed to initialise or is unreachable."""

    status_code = 503
    code = "database_unavailable"


class AudioDecodeError(SaathiError):
    """The uploaded audio could not be decoded or was not audio at all."""

    status_code = 400
    code = "audio_decode_failed"


class InvalidRequestError(SaathiError):
    """A well-formed request asked for something this server cannot do."""

    status_code = 422
    code = "invalid_request"


class NotFoundError(SaathiError):
    """A referenced resource (e.g. a chat session) does not exist."""

    status_code = 404
    code = "not_found"


class UnauthorizedError(SaathiError):
    """The 3-field patient login did not match (deliberately vague)."""

    status_code = 401
    code = "invalid_credentials"


class ConflictError(SaathiError):
    """A concurrent write won the race; the client should retry."""

    status_code = 409
    code = "conflict"


class ClinicClosedError(SaathiError):
    """The clinic is not accepting walk-ins (paused, closed, or full)."""

    status_code = 409
    code = "clinic_not_accepting"


class ForbiddenError(SaathiError):
    """The feature is disabled on this deployment (e.g. demo login in prod)."""

    status_code = 403
    code = "forbidden"
