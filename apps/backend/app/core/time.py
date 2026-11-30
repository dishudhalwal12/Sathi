"""IST wall-clock helpers for the clinic domain.

Every time a doctor or patient sees is Asia/Kolkata. The database stores
timestamps in UTC (``TIMESTAMPTZ``), while ``booking_date`` / ``slot_time`` /
``open_time`` / ``close_time`` are IST wall-clock and carry no offset — that is
what the frontend expects (``HH:MM``), and it keeps the doctor's day from
shifting when the server runs in UTC.

Keep this module dependency-free: it is imported by models, services and tests.
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")

#: A day is never more than 96 slots; protects the slot generator from bad input.
MAX_SLOTS_PER_DAY = 96

_HHMM_FORMATS = ("%H:%M", "%H:%M:%S", "%H")


def now_ist() -> datetime:
    """Current time in IST (timezone-aware)."""
    return datetime.now(IST)


def today_ist() -> date:
    """Today's date in IST — the only "today" the clinic ever means."""
    return now_ist().date()


def parse_hhmm(value: str | time) -> time:
    """Parse ``"09:30"`` / ``"09:30:00"`` / ``"9"`` or pass a :class:`time` through."""
    if isinstance(value, time):
        return value.replace(microsecond=0)
    text = (value or "").strip()
    for fmt in _HHMM_FORMATS:
        try:
            return datetime.strptime(text, fmt).time()
        except ValueError:
            continue
    raise ValueError(f"Expected a HH:MM time, got {value!r}")


def to_hhmm(value: time | None) -> str | None:
    """Format a time as the ``HH:MM`` the UI renders (``None`` stays ``None``)."""
    return None if value is None else value.strftime("%H:%M")


def combine_ist(day: date, at: time) -> datetime:
    """Attach the IST timezone to a clinic date + wall-clock time."""
    return datetime.combine(day, parse_hhmm(at), tzinfo=IST)


def slot_times(
    open_time: str | time,
    close_time: str | time,
    step_minutes: int,
) -> list[time]:
    """30-minute-style grid from ``open_time`` up to (not including) ``close_time``.

    ``slot_times("10:00", "12:00", 30)`` -> ``[10:00, 10:30, 11:00, 11:30]``.
    Raises ``ValueError`` for a non-positive step or an inverted window.
    """
    if step_minutes <= 0:
        raise ValueError("step_minutes must be positive")
    start = parse_hhmm(open_time)
    end = parse_hhmm(close_time)
    if end <= start:
        raise ValueError(f"close_time {end} must be after open_time {start}")

    base = date(2000, 1, 1)  # arbitrary, only time-of-day matters
    cursor = datetime.combine(base, start)
    limit = datetime.combine(base, end)
    step = timedelta(minutes=step_minutes)

    slots: list[time] = []
    while cursor < limit and len(slots) < MAX_SLOTS_PER_DAY:
        slots.append(cursor.time())
        cursor += step
    return slots


def is_open_now(
    open_time: str | time,
    close_time: str | time,
    now: datetime | None = None,
) -> bool:
    """True when IST now is inside the clinic's working window."""
    moment = (now or now_ist()).astimezone(IST).time()
    return parse_hhmm(open_time) <= moment < parse_hhmm(close_time)


def minutes_until(open_time: str | time, now: datetime | None = None) -> int:
    """Minutes until the clinic opens today (0 when it is already open)."""
    moment = (now or now_ist()).astimezone(IST)
    opening = combine_ist(moment.date(), parse_hhmm(open_time))
    return max(0, int((opening - moment).total_seconds() // 60))


__all__ = [
    "IST",
    "MAX_SLOTS_PER_DAY",
    "combine_ist",
    "is_open_now",
    "minutes_until",
    "now_ist",
    "parse_hhmm",
    "slot_times",
    "to_hhmm",
    "today_ist",
]
