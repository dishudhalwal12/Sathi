"""Emergency detection for the receptionist.

This runs **before** the LLM (and works when the LLM is unavailable), because a
missed cardiac emergency is the one failure a clinic product cannot have. It is
deliberately conservative: a hit produces the 108/112 instruction, and a negation
within a few words ("no chest pain", "seene me dard nahi") cancels it.
"""

from __future__ import annotations

import re

#: Phrases that mean "get help now", across Hindi / English / Hinglish.
EMERGENCY_PATTERNS = (
    r"chest\s*pain",
    r"seene?\s*(mein?|me)\s*(dard|bhaari|bhari|jalan)",
    r"heart\s*attack",
    r"dil\s*(ka)?\s*(attack|dard)",
    r"saans?\s*(nahi|na)\s*(aa|a)\s*rah",
    r"breath(ing)?\s*(difficulty|cannot|can'?t)",
    r"dam\s*ghut",
    r"bahut\s*zyada\s*(khoon|blood)",
    r"heavy\s*bleed",
    r"khoon\s*(beh|nikal)\s*rah",
    r"behosh",
    r"unconscious",
    r"faint(ed)?",
    r"mirgi|seizure|fits",
    r"paralysis|lakwa",
    r"accident|hadsa",
    r"poison|zeher",
)

#: Negations that cancel an emergency match when they appear just before it.
NEGATIONS = (
    "nahi",
    "nahin",
    "not",
    "no ",
    "without",
    "bina",
    "छह",
)

_WINDOW = 18  # characters before the match to inspect for a negation

_COMPILED = [(pattern, re.compile(pattern, re.IGNORECASE)) for pattern in EMERGENCY_PATTERNS]


def detect_emergency(text: str) -> bool:
    """True when the utterance describes a medical emergency (negation aware)."""
    if not text or not text.strip():
        return False
    lowered = text.lower()
    for _pattern, regex in _COMPILED:
        for match in regex.finditer(lowered):
            start = max(0, match.start() - _WINDOW)
            prefix = lowered[start : match.start()]
            if any(negation in prefix for negation in NEGATIONS):
                continue
            return True
    return False


def emergency_reply(lang: str | None = None) -> str:
    """The one instruction that must be spoken clearly and never paraphrased."""
    return (
        "Yeh emergency ho sakti hai. Kripya turant 108 ya 112 par call karein, "
        "ya nazdeeki hospital ke emergency ward jaayein. "
        "Main aapke liye doctor ka token bhi bana sakta hoon, lekin pehle madad lein."
    )


def emergency_dial() -> str:
    """India's ambulance / emergency numbers."""
    return "108"


__all__ = [
    "EMERGENCY_PATTERNS",
    "NEGATIONS",
    "detect_emergency",
    "emergency_dial",
    "emergency_reply",
]
