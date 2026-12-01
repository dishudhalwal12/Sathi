"""Doctor-side commands: a dictated sentence becomes a validated change.

The hackathon flow is dictation, not a microphone. Wispr Flow (desktop) types the
doctor's speech into the focused field of the doctor dashboard; this module turns
that sentence into a typed command the UI can show and the doctor can confirm.

Design rules
------------
* **Deterministic first.** A small grammar covers the sentences doctors actually
  say — "not available on Sunday and Monday", "open 10 to 5", "pause bookings
  for today" — in English, Hinglish and Devanagari, with no LLM key and no
  network. The demo must never dead-end on a missing API key.
* **The model is a fallback, not the source of truth.** Whatever it returns is
  re-validated here and clamped to the same weekday vocabulary the database uses,
  so a hallucinated day can never reach a doctor's schedule.
* **Nothing is written here.** A result carries a patch; the doctor confirms it
  and the existing ``PATCH /doctors/{id}/availability`` applies it.

Weekdays are the three-letter form stored in ``doctors.working_days`` and used by
the settings form, so a parsed change and a hand-edited change are the same thing.
"""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass, field
from string import Template
from typing import Any, Literal

from app.core.config import Settings
from app.core.time import parse_hhmm, to_hhmm

logger = logging.getLogger(__name__)

CommandIntent = Literal["availability", "patient_search", "unknown"]

DAY_ORDER: tuple[str, ...] = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
WEEKDAY_LABEL: dict[str, str] = {
    "Mon": "Monday",
    "Tue": "Tuesday",
    "Wed": "Wednesday",
    "Thu": "Thursday",
    "Fri": "Friday",
    "Sat": "Saturday",
    "Sun": "Sunday",
}

#: Everything a doctor may say for a weekday: English, Hinglish and Devanagari.
_DAY_TOKENS: dict[str, str] = {
    "monday": "Mon",
    "mon": "Mon",
    "somvar": "Mon",
    "somwar": "Mon",
    "somvaar": "Mon",
    "सोमवार": "Mon",
    "सोम": "Mon",
    "tuesday": "Tue",
    "tue": "Tue",
    "tues": "Tue",
    "tuseday": "Tue",
    "mangalvar": "Tue",
    "mangalwar": "Tue",
    "मंगलवार": "Tue",
    "wednesday": "Wed",
    "wed": "Wed",
    "weds": "Wed",
    "wednsday": "Wed",
    "budhvar": "Wed",
    "budhwar": "Wed",
    "बुधवार": "Wed",
    "thursday": "Thu",
    "thu": "Thu",
    "thur": "Thu",
    "thurs": "Thu",
    "guruvar": "Thu",
    "guruwar": "Thu",
    "brihaspativar": "Thu",
    "गुरुवार": "Thu",
    "बृहस्पतिवार": "Thu",
    "friday": "Fri",
    "fri": "Fri",
    "shukravar": "Fri",
    "shukrawar": "Fri",
    "शुक्रवार": "Fri",
    "saturday": "Sat",
    "sat": "Sat",
    "saturaday": "Sat",
    "shanivar": "Sat",
    "shaniwar": "Sat",
    "शनिवार": "Sat",
    "sunday": "Sun",
    "sun": "Sun",
    "sundya": "Sun",
    "ravivar": "Sun",
    "raviwar": "Sun",
    "itvar": "Sun",
    "रविवार": "Sun",
    "इतवार": "Sun",
}

#: Latin word characters plus the whole Devanagari block, so boundaries hold for
#: "रविवार" (its matras are not ``\w`` in Python's ``re``).
_EDGE = r"a-zA-Z0-9_\u0900-\u097F\u200d"


def _alt(tokens: Any) -> str:
    return "|".join(re.escape(token) for token in sorted(tokens, key=len, reverse=True))


_DAY_RE = re.compile(
    rf"(?<![{_EDGE}])(?P<day>{_alt(_DAY_TOKENS)})(?![{_EDGE}])",
    re.IGNORECASE,
)

_NEGATION_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"not|never|no|none|can'?t|cannot|won'?t|don'?t|doesn'?t|isn'?t|"
    r"unavailable|off|closed?|shut|holidays?|leave|break|rest|"
    r"chhutti|chhuti|chutti|bandh?|nahi|nahin|nhi|mat|"
    r"छुट्टी|बंद|नहीं|अवकाश"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_POSITIVE_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"available|open|opened|opening|working|work|free|yes|haan|ha|"
    r"come|coming|there|chalu|shuru|start|resume|back|duty|"
    r"उपलब्ध|खुला|खुल|चालू|आऊंगा|आऊँगा|हाँ|काम|ड्यूटी"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_STRONG_NEGATION_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"not|never|no|none|can'?t|cannot|won'?t|don'?t|doesn'?t|isn'?t|"
    r"unavailable|off|closed|holidays?|leave|chhutti|chhuti|chutti|bandh?|"
    r"nahi|nahin|nhi|mat|छुट्टी|बंद|नहीं|अवकाश"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_ONLY_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:only|just|sirf|bas|केवल|सिर्फ)(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_PAUSE_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"pause|paused|stop|stopped|halt|hold|no\s+more|"
    r"accept\w*\s+band|bookings?\s+band|opd\s+band|band\s+karo|band\s+kar|"
    r"shut|closed?|bandh?|roko|"
    r"बंद\s*कर\w*|रोको|बंद"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_RESUME_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"resume|restart|reopen|start|accept|open|available|back|chalu|shuru|"
    r"चालू|शुरू|खोलो|खुला"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

#: "today"/"tomorrow" have no per-date column in the clinic schema, so a leave
#: for one of them is applied as "stop new bookings" with a note saying so.
_TODAY_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:today|tomorrow|tonight|aaj|kal|abhi|now|"
    r"आज|कल|अभी)(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_CLINIC_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:clinic|opd|bookings?|appointments?|patients?|"
    r"kaam|kam|practice|दवाखाना|क्लिनिक|अस्पताल|मरीज़|मरीज)(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_MER = r"(?:am|pm|a\.m\.?|p\.m\.?|o'?clock|baje|बजे)"
_CONNECTOR = r"(?:to|till|until|through|thru|se|tak|-|–|—|से|तक)"

_TIME_RANGE_RE = re.compile(
    rf"(?<![\d:])(?P<h1>\d{{1,2}})(?::(?P<m1>\d{{2}}))?\s*(?P<mer1>{_MER})?"
    rf"\s*{_CONNECTOR}\s*"
    rf"(?<![\d:])(?P<h2>\d{{1,2}})(?::(?P<m2>\d{{2}}))?\s*(?P<mer2>{_MER})?",
    re.IGNORECASE,
)

_SINGLE_TIME_RE = re.compile(
    rf"(?<![\d:])(?P<h>\d{{1,2}})(?::(?P<m>\d{{2}}))?\s*(?P<mer>{_MER})",
    re.IGNORECASE,
)

_CLOSE_WORDS = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:close|closing|shut|shutting|till|until|end|band|"
    r"बंद|तक)(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)
_OPEN_WORDS = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:open|opening|start|starting|from|khul|se|"
    r"खुल|से)(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_RANGE_BETWEEN_RE = re.compile(
    rf"^\s*(?:{_CONNECTOR})\s*(?:{_CONNECTOR})?\s*$",
    re.IGNORECASE,
)

_SEGMENT_SPLIT_RE = re.compile(
    r"(\band\b|\baur\b|\bbut\b|\blekin\b|\bplus\b|\balso\b|&|[,;.!?\n])",
    re.IGNORECASE,
)
_CONTRAST = {"but", "lekin"}

_SEARCH_TRIGGER_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"find|search|look\s*up|lookup|pull\s*up|show|display|bring\s*up|"
    r"patient|patients|history|record|records|details|file|profile|transcript|"
    r"dikhao|dikha|dhundo|dhoondo|khojo|khoj|batao|"
    r"दिखाओ|दिखा|खोजो|ढूंढो|खोज|रिकॉर्ड|इतिहास|बताओ|मरीज़|मरीज"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_SEARCH_CUE_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:"
    r"find|search|look\s*up|lookup|pull\s*up|show|open|display|bring\s*up|"
    r"patient|patients|history|record|records|details|file|profile|transcript|"
    r"dikhao|dikha|dikha\s*do|dhundo|dhoondo|khojo|khoj|batao|bata|"
    r"ka|ki|ke|of|for|me|the|a|an|please|plz|"
    r"दिखाओ|दिखा|खोजो|ढूंढो|खोज|रिकॉर्ड|इतिहास|बताओ|मरीज़|मरीज"
    r")(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_HONORIFIC_RE = re.compile(
    r"(?<![a-zA-Z0-9_\u0900-\u097F])(?:ji|jee|sahab|sahib|sir|madam|ben|bhai)"
    r"(?![a-zA-Z0-9_\u0900-\u097F])",
    re.IGNORECASE,
)

_DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")

_NUMBER_WORDS: dict[str, int] = {
    # Only used immediately before "baje"/"बजे", so "do" (the verb) stays safe.
    "ek": 1,
    "do": 2,
    "teen": 3,
    "char": 4,
    "chaar": 4,
    "paanch": 5,
    "panch": 5,
    "chhe": 6,
    "chhah": 6,
    "saat": 7,
    "aath": 8,
    "nau": 9,
    "das": 10,
    "gyarah": 11,
    "barah": 12,
    "एक": 1,
    "दो": 2,
    "तीन": 3,
    "चार": 4,
    "पाँच": 5,
    "पांच": 5,
    "छह": 6,
    "सात": 7,
    "आठ": 8,
    "नौ": 9,
    "दस": 10,
    "ग्यारह": 11,
    "बारह": 12,
}

_LLM_SYSTEM = Template("""\
You convert one dictated sentence from an Indian clinic doctor into JSON.

Return JSON only. No prose, no markdown, no code fences. Exactly these keys:
{"intent": "availability" | "patient_search" | "unknown",
 "working_days": ["Mon", ...] | null,
 "open_time": "HH:MM" | null,
 "close_time": "HH:MM" | null,
 "is_accepting_bookings": true | false | null,
 "patient_query": string | null}

Rules:
- working_days is the COMPLETE weekly schedule after the change, using only
  Mon Tue Wed Thu Fri Sat Sun. Never return an empty list.
- Use null for anything the doctor did not mention. Never invent a change.
- open_time and close_time are 24-hour HH:MM in India time; closing is after opening.
- is_accepting_bookings is false only when they stop or pause new bookings,
  true only when they resume them.
- patient_query is set only when they ask to find or open a patient record:
  strip command words, keep the name, mobile number or SAATHI ID.

Today is $today ($weekday). Current schedule: working days $days; hours
$open_time-$close_time; new bookings $state.
""")


@dataclass(frozen=True, slots=True)
class Schedule:
    """The four schedule fields a spoken command may change."""

    working_days: tuple[str, ...] = DAY_ORDER
    open_time: str = "09:00"
    close_time: str = "18:00"
    is_accepting_bookings: bool = True

    @classmethod
    def from_doctor(cls, doctor: Any) -> Schedule:
        def _hhmm(value: Any, fallback: str) -> str:
            try:
                return to_hhmm(parse_hhmm(value)) or fallback
            except (TypeError, ValueError):
                return fallback

        return cls(
            working_days=tuple(doctor.working_days or ()),
            open_time=_hhmm(doctor.open_time, "09:00"),
            close_time=_hhmm(doctor.close_time, "18:00"),
            is_accepting_bookings=bool(doctor.is_accepting_bookings),
        )


@dataclass(slots=True)
class CommandResult:
    """What the dashboard needs to preview (and then apply) a command."""

    intent: CommandIntent
    message: str
    patch: dict[str, Any] | None = None
    changes: list[dict[str, str]] = field(default_factory=list)
    patient_query: str | None = None
    used_llm: bool = False

    def as_payload(self) -> dict[str, Any]:
        return {
            "intent": self.intent,
            "message": self.message,
            "patch": self.patch,
            "changes": self.changes,
            "patient_query": self.patient_query,
            "used_llm": self.used_llm,
        }


# ---------------------------------------------------------------------------
# Text helpers
# ---------------------------------------------------------------------------


def _normalise(text: str) -> str:
    """Lowercase, normalise digits, and collapse whitespace without losing words."""
    value = (text or "").translate(_DEVANAGARI_DIGITS).lower()
    value = re.sub(r"[“”‘’\"`]", " ", value)
    value = re.sub(r"\s+", " ", value)
    return value.strip()


def _number_words_to_digits(text: str) -> str:
    """'दस बजे' / 'das baje' -> '10 बजे', but only right before 'baje'."""

    def _replace(match: re.Match[str]) -> str:
        word = match.group("word").lower()
        number = _NUMBER_WORDS.get(word)
        return f"{number} {match.group('baje')}" if number is not None else match.group(0)

    pattern = re.compile(
        rf"(?<![{_EDGE}])(?P<word>{_alt(_NUMBER_WORDS)})\s*(?P<baje>baje|बजे)",
        re.IGNORECASE,
    )
    return pattern.sub(_replace, text)


def _segments(text: str) -> list[tuple[str, str | None]]:
    """Split on coordinating words and punctuation, keeping the separator.

    Polarity is inherited across "and"/"/" (the same request continuing) and reset
    across "but" (a new claim), which is what "Sunday off and Monday also off"
    versus "Sunday off but Monday open" actually mean.
    """
    parts = _SEGMENT_SPLIT_RE.split(text)
    segments: list[tuple[str, str | None]] = []
    pending_separator: str | None = None
    for index, part in enumerate(parts):
        if index % 2 == 1:
            pending_separator = part.strip().lower()
            continue
        if part.strip():
            segments.append((part.strip(), pending_separator))
            pending_separator = None
    return segments


def _day_matches(text: str) -> list[re.Match[str]]:
    return list(_DAY_RE.finditer(text))


def _expand_days(text: str, matches: list[re.Match[str]]) -> list[str]:
    """Days mentioned in one clause, expanding 'Monday to Friday' into five days."""
    days: list[str] = []
    index = 0
    while index < len(matches):
        current = _DAY_TOKENS[matches[index].group("day").lower()]
        days.append(current)
        if index + 1 < len(matches):
            between = text[matches[index].end() : matches[index + 1].start()]
            if _RANGE_BETWEEN_RE.match(between):
                following = _DAY_TOKENS[matches[index + 1].group("day").lower()]
                days.extend(_days_between(current, following))
                index += 2
                continue
        index += 1
    return [day for day in DAY_ORDER if day in set(days)]


def _days_between(start: str, end: str) -> list[str]:
    first, last = DAY_ORDER.index(start), DAY_ORDER.index(end)
    if first < last:
        return list(DAY_ORDER[first + 1 : last + 1])
    return list(DAY_ORDER[first + 1 :]) + list(DAY_ORDER[: last + 1])


def _clock(hour: str, minute: str | None, meridiem: str | None) -> str | None:
    """Turn a spoken hour into ``HH:MM``, assuming a clinic day for bare numbers."""
    try:
        value = int(hour)
        minutes = int(minute) if minute else 0
    except (TypeError, ValueError):
        return None
    if not 0 <= value <= 24 or not 0 <= minutes <= 59:
        return None
    marker = (meridiem or "").lower()
    explicit = marker.startswith(("p", "a"))
    if marker.startswith("p") and value < 12:
        value += 12
    elif marker.startswith("a") and value == 12:
        value = 0
    elif not explicit and 1 <= value <= 7:
        # "10 to 5" / "5 baje" means 17:00: a clinic that opens in the morning
        # closes in the afternoon, never the other way round.
        value += 12
    if value == 24:
        value = 0
    return f"{value:02d}:{minutes:02d}"


def _time_range(text: str) -> tuple[str, str] | None:
    for match in _TIME_RANGE_RE.finditer(text):
        opening = _clock(match.group("h1"), match.group("m1"), match.group("mer1"))
        closing = _clock(match.group("h2"), match.group("m2"), match.group("mer2"))
        if opening and closing:
            return opening, closing
    return None


def _single_time(text: str) -> tuple[str, str] | None:
    """One explicit time with an am/pm or 'baje' marker, routed by its keyword."""
    for match in _SINGLE_TIME_RE.finditer(text):
        value = _clock(match.group("h"), match.group("m"), match.group("mer"))
        if value is None:
            continue
        prefix = text[max(0, match.start() - 28) : match.start()]
        closes = list(_CLOSE_WORDS.finditer(prefix))
        opens = list(_OPEN_WORDS.finditer(prefix))
        if closes and (not opens or closes[-1].start() > opens[-1].start()):
            return "close", value
        if opens:
            return "open", value
    return None


def human_days(days: Any) -> str:
    """'Sunday and Monday' / 'Monday to Saturday' for messages and diff chips."""
    ordered = [day for day in DAY_ORDER if day in set(days)]
    if not ordered:
        return "no days"
    if len(ordered) == 7:
        return "all seven days"
    indices = [DAY_ORDER.index(day) for day in ordered]
    if len(ordered) >= 3 and indices == list(range(indices[0], indices[-1] + 1)):
        return f"{WEEKDAY_LABEL[ordered[0]]} to {WEEKDAY_LABEL[ordered[-1]]}"
    if len(ordered) == 1:
        return WEEKDAY_LABEL[ordered[0]]
    return f"{', '.join(WEEKDAY_LABEL[day] for day in ordered[:-1])} and {WEEKDAY_LABEL[ordered[-1]]}"


def _short_days(days: Any) -> str:
    ordered = [day for day in DAY_ORDER if day in set(days)]
    return ", ".join(ordered) if ordered else "none"


# ---------------------------------------------------------------------------
# Building the result
# ---------------------------------------------------------------------------


def _build(
    schedule: Schedule,
    *,
    days: list[str] | None = None,
    opening: str | None = None,
    closing: str | None = None,
    accepting: bool | None = None,
    extra_note: str | None = None,
) -> CommandResult:
    """Diff a proposed schedule against the current one and describe it."""
    patch: dict[str, Any] = {}
    changes: list[dict[str, str]] = []
    sentences: list[str] = []

    if days is not None:
        new_days = [day for day in DAY_ORDER if day in set(days)]
        if not new_days:
            return CommandResult(
                intent="availability",
                message=(
                    "That would leave no working days, so I left your schedule alone. "
                    "A clinic needs at least one open day."
                ),
            )
        current = [day for day in DAY_ORDER if day in set(schedule.working_days)]
        if new_days != current:
            patch["working_days"] = new_days
            changes.append(
                {
                    "field": "working_days",
                    "label": "Working days",
                    "before": _short_days(current),
                    "after": _short_days(new_days),
                }
            )
            removed = [day for day in current if day not in new_days]
            added = [day for day in new_days if day not in current]
            if removed and len(removed) == len(current):
                sentences.append(f"{human_days(added)} only")
            else:
                if removed:
                    sentences.append(f"{human_days(removed)} off")
                if added:
                    sentences.append(f"{human_days(added)} back on")

    new_open = opening or schedule.open_time
    new_close = closing or schedule.close_time
    if opening is not None or closing is not None:
        try:
            open_at = parse_hhmm(new_open)
            close_at = parse_hhmm(new_close)
        except ValueError:
            return CommandResult(
                intent="availability",
                message="I could not read those times. Try 'open 10 to 5' or 'open at 9:30 am'.",
            )
        if close_at <= open_at:
            return CommandResult(
                intent="availability",
                message=(
                    f"I read that as {new_open} to {new_close}, and closing has to come "
                    "after opening. Nothing was changed."
                ),
            )
        if open_at != parse_hhmm(schedule.open_time):
            patch["open_time"] = new_open
        if close_at != parse_hhmm(schedule.close_time):
            patch["close_time"] = new_close
        if "open_time" in patch or "close_time" in patch:
            changes.append(
                {
                    "field": "hours",
                    "label": "Clinic hours",
                    "before": f"{schedule.open_time} to {schedule.close_time}",
                    "after": f"{new_open} to {new_close}",
                }
            )
            sentences.append(f"hours {new_open} to {new_close}")

    if accepting is not None and accepting != schedule.is_accepting_bookings:
        patch["is_accepting_bookings"] = accepting
        changes.append(
            {
                "field": "is_accepting_bookings",
                "label": "New bookings",
                "before": "accepting" if schedule.is_accepting_bookings else "paused",
                "after": "accepting" if accepting else "paused",
            }
        )
        sentences.append("new bookings open again" if accepting else "new bookings paused")

    if not changes:
        return CommandResult(
            intent="availability",
            message="That already matches your schedule, so nothing needs to change.",
        )

    message = "Got it: " + ", ".join(sentences) + "."
    if extra_note:
        message = f"{message} {extra_note}"
    return CommandResult(intent="availability", message=message, patch=patch, changes=changes)


# ---------------------------------------------------------------------------
# Deterministic parser
# ---------------------------------------------------------------------------


def parse_command(text: str, doctor: Any) -> CommandResult:
    """Interpret one dictated sentence without any network call."""
    schedule = Schedule.from_doctor(doctor)
    raw = _number_words_to_digits(_normalise(text))
    if not raw:
        return CommandResult(
            intent="unknown",
            message="Type or dictate a change, for example 'not available on Sunday'.",
        )

    records: list[dict[str, Any]] = []
    for segment, separator in _segments(raw):
        negated = bool(_NEGATION_RE.search(segment))
        positive = bool(_POSITIVE_RE.search(segment)) and not negated
        day_matches = _day_matches(segment)
        window = _time_range(segment)
        single = _single_time(segment) if window is None else None
        ambiguous = (
            single is not None
            and bool(day_matches)
            and not _STRONG_NEGATION_RE.search(segment)
        )
        records.append(
            {
                # "close at 2 pm on Saturday" is hours on one day, which a weekly
                # schedule cannot hold — say nothing rather than guess.
                "skip": ambiguous,
                "contrast": (separator or "") in _CONTRAST,
                "segment": segment,
                "negated": negated,
                "polarity": "off" if negated else "on" if (positive or window or single) else None,
                "days": _expand_days(segment, day_matches) if day_matches else [],
                "only": bool(_ONLY_RE.search(segment)),
                "window": window,
                "single": single,
            }
        )

    # "Sunday and Monday off" puts the day before its cue, so an unmarked clause
    # borrows the polarity of the next marked clause before a "but" resets it.
    resolved: list[str | None] = []
    polarity: str | None = None
    for record in records:
        if record["contrast"]:
            polarity = None
        if record["polarity"] is not None:
            polarity = record["polarity"]
        resolved.append(polarity)
    for index, record in enumerate(records):
        if record["skip"] or resolved[index] is not None:
            continue
        for following in range(index + 1, len(records)):
            if records[following]["contrast"]:
                break
            if records[following]["window"] is not None or records[following]["single"] is not None:
                # "Saturday half day, close at 2 pm": the next clause is about
                # hours, so it says nothing about Saturday being a day off.
                break
            if records[following]["polarity"] is not None:
                resolved[index] = records[following]["polarity"]
                break

    days_off: list[str] = []
    days_on: list[str] = []
    only_days = False
    accepting: bool | None = None
    opening: str | None = None
    closing: str | None = None
    saw_schedule_cue = False

    for index, record in enumerate(records):
        if record["skip"]:
            continue
        active = resolved[index]
        segment = record["segment"]

        if record["days"] and active is not None:
            saw_schedule_cue = True
            only_days = only_days or record["only"]
            if active == "off":
                days_off.extend(record["days"])
            else:
                days_on.extend(record["days"])

        window = record["window"]
        single = record["single"]
        if window is not None and active == "on":
            saw_schedule_cue = True
            opening, closing = window
        elif single is not None and active == "on":
            saw_schedule_cue = True
            side, value = single
            if side == "close":
                closing = value
            else:
                opening = value
        elif record["days"] or window is not None or single is not None:
            # A day or a time already said its part; it is not a pause request.
            continue
        else:
            # "pause bookings", "clinic band", "not available today" — the only
            # per-date schedule flag the schema has is the bookings switch.
            paused = bool(_PAUSE_RE.search(segment)) or (
                record["negated"]
                and bool(_TODAY_RE.search(segment) or _CLINIC_RE.search(segment))
            )
            resumed = bool(_RESUME_RE.search(segment)) and not paused
            if paused or resumed:
                saw_schedule_cue = True
                accepting = bool(resumed)

    if opening is not None or closing is not None:
        saw_schedule_cue = True

    if saw_schedule_cue:
        proposed_days: list[str] | None = None
        current = [day for day in DAY_ORDER if day in set(schedule.working_days)]
        off = [day for day in DAY_ORDER if day in set(days_off)]
        on = [day for day in DAY_ORDER if day in set(days_on)]
        if off and not on:
            proposed_days = [day for day in current if day not in off]
        elif on and not off:
            proposed_days = on if only_days else [day for day in DAY_ORDER if day in set(current) | set(on)]
        elif on and off:
            proposed_days = [day for day in DAY_ORDER if day in (set(current) | set(on)) - set(off)]

        extra_note = None
        if accepting is False and _TODAY_RE.search(raw):
            extra_note = (
                "A single day off is applied as 'new bookings paused', because the clinic "
                "schedule is weekly; reopen bookings when you are back."
            )
        return _build(
            schedule,
            days=proposed_days,
            opening=opening,
            closing=closing,
            accepting=accepting,
            extra_note=extra_note,
        )

    if _SEARCH_TRIGGER_RE.search(raw):
        query = _patient_query(text)
        if query:
            return CommandResult(
                intent="patient_search",
                message=f'Looking for "{query}" in your patient records.',
                patient_query=query,
            )
        return CommandResult(
            intent="patient_search",
            message="I can look that up — say the patient's name, mobile number or SAATHI ID.",
            patient_query="",
        )

    return CommandResult(
        intent="unknown",
        message=(
            "I didn't catch a schedule change or a patient name. Try "
            "'not available on Sunday and Monday', 'open 10 to 5', or 'find Meera Joshi'."
        ),
    )


def _patient_query(raw: str) -> str:
    """Strip command words from 'find patient Meera Joshi ki history dikhao'."""
    cleaned = _SEARCH_CUE_RE.sub(" ", raw)
    cleaned = _HONORIFIC_RE.sub(" ", cleaned)
    cleaned = re.sub(r"['’]s(?![a-zA-Z])", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" ,.;:-!?'’")
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) >= 10:
        return digits
    return cleaned


# ---------------------------------------------------------------------------
# LLM fallback for sentences the grammar does not cover
# ---------------------------------------------------------------------------


def _from_llm_payload(payload: dict[str, Any], schedule: Schedule) -> CommandResult | None:
    """Validate a model answer against the same rules the grammar follows."""
    intent = payload.get("intent")
    if intent == "patient_search":
        query = str(payload.get("patient_query") or "").strip()
        if not query:
            return None
        return CommandResult(
            intent="patient_search",
            message=f'Looking for "{query}" in your patient records.',
            patient_query=query,
            used_llm=True,
        )
    if intent != "availability":
        return None

    days: list[str] | None = None
    raw_days = payload.get("working_days")
    if isinstance(raw_days, list):
        normalised = []
        for value in raw_days:
            token = str(value).strip().title()[:3]
            if token in DAY_ORDER and token not in normalised:
                normalised.append(token)
        if normalised:
            days = normalised

    opening = _llm_time(payload.get("open_time"))
    closing = _llm_time(payload.get("close_time"))
    accepting = payload.get("is_accepting_bookings")
    if days is None and opening is None and closing is None and not isinstance(accepting, bool):
        # An "I don't know" answer from the model must not become "already matches".
        return None
    result = _build(
        schedule,
        days=days,
        opening=opening,
        closing=closing,
        accepting=bool(accepting) if isinstance(accepting, bool) else None,
    )
    result.used_llm = True
    return result


def _llm_time(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    try:
        return to_hhmm(parse_hhmm(value.strip()))
    except ValueError:
        return None


async def interpret(
    text: str,
    doctor: Any,
    settings: Settings,
    *,
    llm: Any | None = None,
) -> CommandResult:
    """Deterministic parse, then one validated model attempt when configured."""
    result = parse_command(text, doctor)
    if result.intent != "unknown" or not settings.llm_configured:
        return result

    schedule = Schedule.from_doctor(doctor)
    from app.core.time import today_ist

    today = today_ist()
    system = _LLM_SYSTEM.substitute(
        today=today.isoformat(),
        weekday=WEEKDAY_LABEL[DAY_ORDER[today.weekday()]],
        days=", ".join(day for day in DAY_ORDER if day in set(schedule.working_days)),
        open_time=schedule.open_time,
        close_time=schedule.close_time,
        state="open" if schedule.is_accepting_bookings else "paused",
    )
    if llm is None:
        from app.services.clinic_llm import ClinicLLMService

        llm = ClinicLLMService(settings)

    try:
        raw = await llm.complete_text(system=system, user=(text or "").strip(), max_tokens=400)
    except Exception:
        logger.warning("Doctor command LLM fallback failed", exc_info=True)
        return result
    if not raw:
        return result

    payload = _extract_json(raw)
    if payload is None:
        logger.info("Doctor command LLM answer was not JSON")
        return result
    validated = _from_llm_payload(payload, schedule)
    return validated or result


def _extract_json(raw: str) -> dict[str, Any] | None:
    """Tolerate a code fence or a chatty preamble around the object."""
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    if not match:
        return None
    try:
        payload = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    return payload if isinstance(payload, dict) else None


__all__ = [
    "DAY_ORDER",
    "WEEKDAY_LABEL",
    "CommandResult",
    "Schedule",
    "human_days",
    "interpret",
    "parse_command",
]
