"""Phone-number normalisation for the 3-field patient flow.

The PRD has no auth: a patient is identified by name + phone + ``SAATHI-XXXX``.
That makes the phone the join key, so ``+91 98290 12345``, ``9829012345`` and
``098290-12345`` must all resolve to the same patient.
"""

from __future__ import annotations

import re

_DIGITS_ONLY = re.compile(r"\D+")
_INDIAN_MOBILE = re.compile(r"^[6-9]\d{9}$")
_MAX_INPUT = 24


def normalise_phone(value: str | None) -> str:
    """Return the 10-digit Indian mobile number, or ``""`` when it is not one."""
    digits = _DIGITS_ONLY.sub("", (value or "")[:_MAX_INPUT])
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def is_valid_phone(value: str | None) -> bool:
    """True for a plausible Indian mobile (10 digits, starting 6-9)."""
    return bool(_INDIAN_MOBILE.match(normalise_phone(value)))


def mask_phone(value: str | None) -> str:
    """``9829012345`` -> ``98290xxxxx`` for logs and transcripts."""
    digits = normalise_phone(value)
    if len(digits) != 10:
        return "**********"
    return f"{digits[:5]}xxxxx"


__all__ = ["is_valid_phone", "mask_phone", "normalise_phone"]
