"""Human-readable identifiers (``SAATHI-4821``) and their validation.

The patient's user code is the only credential in the PRD's 3-field login, so it
must be short enough to read over the phone, unambiguous when typed back, and
never collide. Generation is random; *uniqueness* is enforced by the database
(``patients.user_code`` is UNIQUE) — callers retry on conflict rather than
scanning first, which keeps the check race-free.
"""

from __future__ import annotations

import re
import secrets

USER_CODE_PREFIX = "SAATHI-"
USER_CODE_DIGITS = 4
#: 4 digits = 9000 codes; collisions are handled by retry + UNIQUE, not by luck.
USER_CODE_ATTEMPTS = 8

_CODE_RE = re.compile(rf"^{re.escape(USER_CODE_PREFIX)}(\d{{{USER_CODE_DIGITS},{USER_CODE_DIGITS + 4}}})$")


def new_user_code() -> str:
    """A fresh code, e.g. ``SAATHI-4821`` (1000–9999, no leading zero surprises)."""
    return f"{USER_CODE_PREFIX}{secrets.randbelow(9000) + 1000}"


def normalise_user_code(value: str | None) -> str:
    """Trim, upper-case and re-add the prefix: ``" saathi-4821 "`` -> ``SAATHI-4821``."""
    text = (value or "").strip().upper()
    if not text:
        return ""
    if text.isdigit():
        return f"{USER_CODE_PREFIX}{text}"
    if not text.startswith(USER_CODE_PREFIX):
        text = f"{USER_CODE_PREFIX}{text.lstrip('-')}"
    return text


def is_valid_user_code(value: str | None) -> bool:
    """True for ``SAATHI-`` + 4–8 digits (after normalisation)."""
    match = _CODE_RE.match(normalise_user_code(value))
    return match is not None


def is_placeholder_code(value: str | None) -> bool:
    """Demo/seed codes (``SAATHI-9001``) so tests and fixtures can spot them."""
    normalized = normalise_user_code(value)
    return normalized.startswith(f"{USER_CODE_PREFIX}9")


__all__ = [
    "USER_CODE_ATTEMPTS",
    "USER_CODE_DIGITS",
    "USER_CODE_PREFIX",
    "is_placeholder_code",
    "is_valid_user_code",
    "new_user_code",
    "normalise_user_code",
]
