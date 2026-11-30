"""Clinic domain logic: patients, tokens, slots and walk-in check-in.

Routers stay thin; the invariants live here:

* a token number is unique per ``(doctor, date)`` — enforced by the database, with
  an advisory lock plus a bounded retry so two walk-ins at the same second get
  ``#7`` and ``#8`` rather than an error;
* an appointment slot cannot be double-booked (partial unique index + retry);
* ``estimated_wait_mins`` never goes negative or absurd.
"""

from __future__ import annotations

import logging
from datetime import date, time
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import ids
from app.core.contacts import normalise_phone
from app.core.exceptions import (
    ClinicClosedError,
    ConflictError,
    NotFoundError,
    UnauthorizedError,
)
from app.core.time import now_ist, slot_times, today_ist
from app.db.models import Booking, CallTranscript, Doctor, Patient

logger = logging.getLogger(__name__)

#: Attempts before giving up on a concurrent token/slot collision.
MAX_ALLOCATION_ATTEMPTS = 3
#: A wait estimate longer than this is noise, not information.
MAX_WAIT_MINUTES = 240
#: How many past visits / transcripts a patient or dashboard view returns.
DEFAULT_HISTORY_LIMIT = 20


# ---------------------------------------------------------------------------
# Lookups
# ---------------------------------------------------------------------------


async def get_doctor(session: AsyncSession, doctor_id: str) -> Doctor:
    """Fetch a doctor or raise a clean 404."""
    doctor = await session.get(Doctor, doctor_id)
    if doctor is None:
        raise NotFoundError("That clinic does not exist.")
    return doctor


async def get_patient(session: AsyncSession, patient_id: str) -> Patient:
    """Fetch a patient or raise a clean 404."""
    patient = await session.get(Patient, patient_id)
    if patient is None:
        raise NotFoundError("That patient does not exist.")
    return patient


# ---------------------------------------------------------------------------
# Patients
# ---------------------------------------------------------------------------


async def upsert_patient(
    session: AsyncSession,
    *,
    full_name: str,
    phone: str,
    city: str | None = None,
) -> Patient:
    """Return the patient for (name, phone), creating one with a fresh code.

    The signup is idempotent: a judge tapping "create" twice must get the same
    ``SAATHI-XXXX``, not two patients.
    """
    name = full_name.strip()
    number = normalise_phone(phone)

    existing = await _find_patient(session, name, number)
    if existing is not None:
        if city and not existing.last_city:
            existing.last_city = city
        return existing

    for _ in range(ids.USER_CODE_ATTEMPTS):
        patient = Patient(
            user_code=ids.new_user_code(),
            full_name=name,
            phone=number,
            last_city=city,
        )
        session.add(patient)
        try:
            await session.flush()
            return patient
        except IntegrityError:
            # Either the user_code or (phone, full_name) collided.
            await session.rollback()
            existing = await _find_patient(session, name, number)
            if existing is not None:
                return existing

    raise ConflictError("Could not allocate a unique Saathi ID. Please try again.")


async def _find_patient(session: AsyncSession, full_name: str, phone: str) -> Patient | None:
    result = await session.execute(
        select(Patient).where(Patient.full_name == full_name, Patient.phone == phone)
    )
    return result.scalar_one_or_none()


async def authenticate_patient(
    session: AsyncSession,
    *,
    full_name: str,
    phone: str,
    user_code: str,
) -> Patient:
    """Verify the PRD's 3-field login.

    One vague message for every failure — never reveal whether the phone exists.
    """
    normalized_code = ids.normalise_user_code(user_code)
    result = await session.execute(
        select(Patient).where(
            Patient.full_name == full_name.strip(),
            Patient.phone == normalise_phone(phone),
            Patient.user_code == normalized_code,
        )
    )
    patient = result.scalar_one_or_none()
    if patient is None:
        raise UnauthorizedError(
            "We could not find a patient with that name, mobile and Saathi ID."
        )
    return patient


async def patient_bookings(
    session: AsyncSession,
    patient_id: str,
    *,
    limit: int = DEFAULT_HISTORY_LIMIT,
) -> list[tuple[Booking, Doctor]]:
    """The patient's bookings, newest first, each with its doctor."""
    result = await session.execute(
        select(Booking, Doctor)
        .join(Doctor, Doctor.id == Booking.doctor_id)
        .where(Booking.patient_id == patient_id)
        .order_by(Booking.booking_date.desc(), Booking.created_at.desc())
        .limit(limit)
    )
    return [(booking, doctor) for booking, doctor in result.all()]


async def patient_transcripts(
    session: AsyncSession,
    patient_id: str,
    *,
    limit: int = DEFAULT_HISTORY_LIMIT,
) -> list[CallTranscript]:
    """Saved calls for a patient, newest first."""
    result = await session.execute(
        select(CallTranscript)
        .where(CallTranscript.patient_id == patient_id)
        .order_by(CallTranscript.created_at.desc())
        .limit(limit)
    )
    return list(result.scalars().all())


# ---------------------------------------------------------------------------
# Queue: tokens and slots
# ---------------------------------------------------------------------------


async def allocate_token(
    session: AsyncSession,
    *,
    doctor_id: str,
    day: date,
    is_postgres: bool,
) -> int:
    """Next token number for ``(doctor, day)``.

    Postgres takes a transaction-scoped advisory lock so concurrent callers
    serialise; every backend additionally relies on the UNIQUE constraint and the
    retry loop in :func:`create_checkin`.
    """
    if is_postgres:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
            {"key": f"token:{doctor_id}:{day.isoformat()}"},
        )

    highest = await session.scalar(
        select(func.max(Booking.token_number)).where(
            Booking.doctor_id == doctor_id,
            Booking.booking_date == day,
            Booking.booking_type == "TOKEN",
        )
    )
    return int(highest or 0) + 1


async def booked_slots(session: AsyncSession, *, doctor_id: str, day: date) -> set[time]:
    """Slot times already taken today (cancelled ones are free again)."""
    result = await session.execute(
        select(Booking.slot_time).where(
            Booking.doctor_id == doctor_id,
            Booking.booking_date == day,
            Booking.booking_type == "APPOINTMENT",
            Booking.status != "CANCELLED",
            Booking.slot_time.is_not(None),
        )
    )
    return {slot for slot in result.scalars().all() if slot is not None}


async def next_free_slot(
    session: AsyncSession,
    doctor: Doctor,
    day: date,
    *,
    after: time | None = None,
) -> time | None:
    """First open slot of the day, or ``None`` when the day is full.

    ``after`` skips wall-clock times that have already passed; callers booking
    *today* pass ``now_ist().time()``. Tests and the slot grid can omit it.
    """
    taken = await booked_slots(session, doctor_id=doctor.id, day=day)
    for slot in slot_times(doctor.open_time, doctor.close_time, doctor.avg_consult_minutes):
        if after is not None and slot <= after:
            continue
        if slot not in taken:
            return slot
    return None


async def next_available_slot(
    session: AsyncSession, doctor: Doctor, *, horizon_days: int = 7
) -> tuple[date, time] | None:
    """First free appointment across today + the booking horizon."""
    from datetime import timedelta

    start = today_ist()
    now = now_ist().time()
    for offset in range(max(1, horizon_days)):
        day = start + timedelta(days=offset)
        slot = await next_free_slot(session, doctor, day, after=now if offset == 0 else None)
        if slot is not None:
            return day, slot
    return None


def estimate_wait(doctor: Doctor, token_number: int | None) -> int:
    """Minutes of queue ahead of ``token_number`` (clamped to something sane)."""
    if token_number is None:
        return 0
    ahead = max(token_number - doctor.current_serving_token, 0)
    return min(ahead * max(doctor.avg_consult_minutes, 1), MAX_WAIT_MINUTES)


def accepting_from(doctor: Doctor) -> str | None:
    """When a paused/closed clinic reopens, as ``HH:MM`` (``None`` when open)."""
    from app.core.time import to_hhmm

    if not doctor.is_accepting_bookings:
        return to_hhmm(doctor.open_time)
    return None


# ---------------------------------------------------------------------------
# Walk-in check-in
# ---------------------------------------------------------------------------


async def create_checkin(
    session: AsyncSession,
    *,
    doctor: Doctor,
    full_name: str,
    phone: str,
    symptoms_summary: str | None = None,
    is_postgres: bool,
    source: str = "OFFLINE_QR",
    checked_in: bool = True,
    preferred_slot: time | None = None,
) -> tuple[Booking, Patient, int]:
    """Create an ``OFFLINE_QR`` booking and return ``(booking, patient, wait)``.

    TOKEN clinics get the next number; APPOINTMENT clinics get the earliest free
    slot. Both retry on a lost race and surface a 409 rather than a 500.
    """
    if not doctor.is_accepting_bookings:
        raise ClinicClosedError(
            f"{doctor.clinic_name} is not accepting walk-ins right now. "
            "Please ask the front desk."
        )

    day = today_ist()
    booking_day = day
    patient = await upsert_patient(session, full_name=full_name, phone=phone)

    for attempt in range(MAX_ALLOCATION_ATTEMPTS):
        if doctor.booking_mode == "TOKEN":
            token_number = await allocate_token(
                session, doctor_id=doctor.id, day=day, is_postgres=is_postgres
            )
            slot_time = None
        else:
            booking_day = day
            if preferred_slot is not None:
                taken = await booked_slots(session, doctor_id=doctor.id, day=day)
                if preferred_slot <= now_ist().time():
                    raise ConflictError("That appointment time has already passed. Please pick another.")
                if preferred_slot in taken:
                    raise ConflictError("That appointment slot was just taken. Please pick another.")
                slot_time = preferred_slot
            else:
                found = await next_available_slot(session, doctor)
                if found is None:
                    raise ClinicClosedError(
                        f"{doctor.clinic_name} has no appointment slots in the next 7 days."
                    )
                booking_day, slot_time = found
            token_number = None

        booking = Booking(
            patient_id=patient.id,
            doctor_id=doctor.id,
            booking_date=booking_day,
            booking_type=doctor.booking_mode,
            source=source,
            token_number=token_number,
            slot_time=slot_time,
            symptoms_summary=(symptoms_summary or None),
            status="CONFIRMED",
            attendee_name=patient.full_name,
            checked_in_at=now_ist() if checked_in else None,
        )
        session.add(booking)
        try:
            await session.flush()
        except IntegrityError:
            await session.rollback()
            logger.info(
                "Check-in race for doctor %s on %s (attempt %s) — retrying",
                doctor.id,
                day,
                attempt + 1,
            )
            if attempt == MAX_ALLOCATION_ATTEMPTS - 1:
                raise ConflictError("The queue just changed. Please tap once more.") from None
            patient = await upsert_patient(session, full_name=full_name, phone=phone)
            continue

        wait = estimate_wait(doctor, booking.token_number)
        return booking, patient, wait

    raise ConflictError("The queue just changed. Please tap once more.")


def checkin_status_payload(doctor: Doctor, *, day: date | None = None) -> dict[str, Any]:
    """Fields shared by ``GET /api/checkin/{id}/status``."""
    return {
        "date": (day or today_ist()).isoformat(),
        "current_serving_token": doctor.current_serving_token,
        "estimated_wait_mins": estimate_wait(doctor, doctor.current_serving_token + 1)
        if doctor.booking_mode == "TOKEN"
        else 0,
        "is_accepting_bookings": doctor.is_accepting_bookings,
        "accepting_from": accepting_from(doctor),
    }


# ---------------------------------------------------------------------------
# Doctor workspace
# ---------------------------------------------------------------------------


DEMO_DOCTOR_EMAILS = {
    "TOKEN": "dr.mahesh@saathi.demo",
    "APPOINTMENT": "dr.nishant@saathi.demo",
}


async def demo_doctor(session: AsyncSession, mode: str) -> Doctor:
    """A seeded clinic for one-click judge login.

    Pin the PRD demo doctors by email. Ordering by name used to return Dr. Kabir
    Jain / Dr. Arjun Mehta once the full seed was loaded, which made the
    dashboard label and the actual clinic disagree.
    """
    email = DEMO_DOCTOR_EMAILS.get(mode)
    doctor = (
        await session.scalar(select(Doctor).where(Doctor.email == email))
        if email
        else None
    )
    if doctor is None:
        result = await session.execute(
            select(Doctor).where(Doctor.booking_mode == mode).order_by(Doctor.full_name)
        )
        doctor = result.scalars().first()
    if doctor is None:
        raise NotFoundError(
            "No demo clinic is seeded for that mode. Run database/init.sql on this database."
        )
    return doctor


async def onboard_doctor(session: AsyncSession, payload: Any) -> Doctor:
    """Create a clinic, or return the existing one for that email."""
    existing = await session.scalar(select(Doctor).where(Doctor.email == payload.email))
    if existing is not None:
        return existing

    from app.core.time import parse_hhmm

    doctor = Doctor(
        email=payload.email,
        full_name=payload.full_name.strip(),
        clinic_name=payload.clinic_name.strip(),
        specialization=payload.specialization.strip(),
        city=payload.city.strip(),
        pincode=payload.pincode.strip(),
        address=payload.address.strip(),
        google_maps_url=payload.google_maps_url or None,
        consultation_fee=payload.consultation_fee,
        booking_mode=payload.booking_mode,
        working_days=list(payload.working_days or []),
        open_time=parse_hhmm(payload.open_time),
        close_time=parse_hhmm(payload.close_time),
        avg_consult_minutes=payload.avg_consult_minutes,
    )
    session.add(doctor)
    await session.flush()
    return doctor


async def update_availability(session: AsyncSession, doctor: Doctor, patch: Any) -> Doctor:
    """Apply a partial clinic-settings update (PATCH semantics)."""
    from app.core.time import parse_hhmm

    data = patch.model_dump(exclude_unset=True)
    if data.get("open_time"):
        doctor.open_time = parse_hhmm(data["open_time"])
    if data.get("close_time"):
        doctor.close_time = parse_hhmm(data["close_time"])
    for field in ("booking_mode", "consultation_fee", "avg_consult_minutes", "working_days"):
        value = data.get(field)
        if value is not None:
            setattr(doctor, field, value)
    if data.get("is_accepting_bookings") is not None:
        doctor.is_accepting_bookings = bool(data["is_accepting_bookings"])
    await session.flush()
    return doctor


def _queue_order() -> tuple[Any, ...]:
    """Queue order: tokens first for TOKEN clinics, slots first otherwise."""
    return (
        Booking.token_number.asc().nulls_last(),
        Booking.slot_time.asc().nulls_last(),
        Booking.created_at.asc(),
    )


async def day_bookings(
    session: AsyncSession, *, doctor_id: str, day: date
) -> list[tuple[Booking, Patient]]:
    """Every booking for a doctor on a day, with its patient, in queue order."""
    result = await session.execute(
        select(Booking, Patient)
        .join(Patient, Patient.id == Booking.patient_id)
        .where(Booking.doctor_id == doctor_id, Booking.booking_date == day)
        .order_by(*_queue_order())
    )
    return [(booking, patient) for booking, patient in result.all()]


async def transcripts_for_bookings(
    session: AsyncSession, booking_ids: list[str]
) -> dict[str, CallTranscript]:
    """Latest transcript per booking id (for the emergency badge + excerpt)."""
    if not booking_ids:
        return {}
    result = await session.execute(
        select(CallTranscript)
        .where(CallTranscript.booking_id.in_(booking_ids))
        .order_by(CallTranscript.created_at.asc())
    )
    transcripts: dict[str, CallTranscript] = {}
    for transcript in result.scalars().all():
        if transcript.booking_id:
            transcripts[transcript.booking_id] = transcript
    return transcripts


def dashboard_payload(
    doctor: Doctor,
    rows: list[tuple[Booking, Patient]],
    transcripts: dict[str, CallTranscript],
    *,
    day: date,
) -> dict[str, Any]:
    """Assemble ``DoctorDashboard`` from rows already fetched."""
    active = [booking for booking, _ in rows if booking.status != "CANCELLED"]
    queue = [
        (booking, patient)
        for booking, patient in rows
        if booking.status in {"CONFIRMED", "IN_PROGRESS"}
    ]
    now_serving = next(
        ((booking, patient) for booking, patient in rows if booking.status == "IN_PROGRESS"),
        None,
    )

    next_token: int | None = None
    if doctor.booking_mode == "TOKEN":
        highest = max((booking.token_number or 0) for booking, _ in rows) if rows else 0
        next_token = highest + 1
        wait = estimate_wait(doctor, next_token)
    else:
        wait = min(len(queue) * max(doctor.avg_consult_minutes, 1), MAX_WAIT_MINUTES)

    kpis = {
        "total_visits": len(active),
        "currently_serving_token": doctor.current_serving_token,
        "estimated_wait_mins": wait,
        "online_count": sum(1 for booking in active if booking.source != "OFFLINE_QR"),
        "walkin_count": sum(1 for booking in active if booking.source == "OFFLINE_QR"),
        "completed_count": sum(1 for booking in active if booking.status == "COMPLETED"),
        "cancelled_count": sum(1 for booking, _ in rows if booking.status == "CANCELLED"),
    }

    def entry(booking: Booking, patient: Patient) -> dict[str, Any]:
        transcript = transcripts.get(booking.id)
        return {
            "booking": booking,
            "patient": {
                "id": patient.id,
                "full_name": patient.full_name,
                "user_code": patient.user_code,
                "phone": patient.phone,
                "last_city": patient.last_city,
            },
            "transcript_excerpt": (transcript.summary if transcript else None),
            "emergency_triggered": bool(transcript.emergency_triggered) if transcript else False,
        }

    return {
        "doctor": doctor,
        "date": day.isoformat(),
        "kpis": kpis,
        "now_serving": entry(*now_serving) if now_serving else None,
        "queue": [entry(booking, patient) for booking, patient in queue],
        "next_token_number": next_token,
    }


async def call_next_token(session: AsyncSession, doctor: Doctor, *, day: date | None = None) -> Doctor:
    """Advance the queue exactly once, even under concurrent clicks.

    Locks the doctor row (``SELECT … FOR UPDATE`` on Postgres, a no-op on SQLite
    where the write lock already serialises), completes whoever is in the chair
    and promotes the next waiting patient.
    """
    target_day = day or today_ist()

    # Serialise queue mutations for this clinic.
    locked = await session.execute(select(Doctor).where(Doctor.id == doctor.id).with_for_update())
    locked.scalar_one_or_none()

    in_chair = await session.scalar(
        select(Booking)
        .where(
            Booking.doctor_id == doctor.id,
            Booking.booking_date == target_day,
            Booking.status == "IN_PROGRESS",
        )
        .order_by(*_queue_order())
        .limit(1)
    )
    if in_chair is not None:
        in_chair.status = "COMPLETED"

    upcoming = await session.scalar(
        select(Booking)
        .where(
            Booking.doctor_id == doctor.id,
            Booking.booking_date == target_day,
            Booking.status == "CONFIRMED",
        )
        .order_by(*_queue_order())
        .limit(1)
    )
    if upcoming is not None:
        upcoming.status = "IN_PROGRESS"
        upcoming.called_at = now_ist()
        if upcoming.token_number is not None:
            doctor.current_serving_token = upcoming.token_number

    await session.flush()
    return doctor


async def appointments_payload(
    session: AsyncSession, doctor: Doctor, day: date
) -> dict[str, Any]:
    """The day's slot grid with who holds each slot."""
    rows = await day_bookings(session, doctor_id=doctor.id, day=day)
    taken: dict[time, tuple[Booking, Patient]] = {}
    for booking, patient in rows:
        if booking.slot_time is not None and booking.status != "CANCELLED":
            taken[booking.slot_time] = (booking, patient)

    slots = []
    for slot in slot_times(doctor.open_time, doctor.close_time, doctor.avg_consult_minutes):
        held = taken.get(slot)
        slots.append(
            {
                "time": slot.strftime("%H:%M"),
                "status": "booked" if held else "available",
                "patient_name": held[1].full_name if held else None,
                "in_progress": bool(held and held[0].status == "IN_PROGRESS"),
            }
        )
    return {"doctor": doctor, "date": day.isoformat(), "slots": slots}


async def search_patients(
    session: AsyncSession, *, query: str, limit: int = 50
) -> list[dict[str, Any]]:
    """Search by name, phone or Saathi ID; enrich with history and transcripts.

    Deliberately simple (a few queries per hit, capped at 50) — a hackathon
    clinic has tens of patients per day, not thousands.
    """
    from sqlalchemy import or_

    term = f"%{query.strip()}%"
    if not query.strip():
        return []
    matched = await session.execute(
        select(Patient)
        .where(
            or_(
                Patient.full_name.ilike(term),
                Patient.phone.ilike(term),
                Patient.user_code.ilike(term),
            )
        )
        .order_by(Patient.created_at.desc())
        .limit(limit)
    )
    hits: list[dict[str, Any]] = []
    for patient in matched.scalars().all():
        bookings = await session.execute(
            select(Booking)
            .where(Booking.patient_id == patient.id)
            .order_by(Booking.booking_date.desc(), Booking.created_at.desc())
            .limit(5)
        )
        booking_rows = list(bookings.scalars().all())
        transcripts = await session.execute(
            select(CallTranscript)
            .where(CallTranscript.patient_id == patient.id)
            .order_by(CallTranscript.created_at.desc())
            .limit(5)
        )
        hits.append(
            {
                "patient": patient,
                "last_visit": booking_rows[0].booking_date.isoformat() if booking_rows else None,
                "visit_count": len(booking_rows),
                "bookings": booking_rows,
                "transcripts": list(transcripts.scalars().all()),
            }
        )
    return hits


__all__ = [
    "DEFAULT_HISTORY_LIMIT",
    "MAX_ALLOCATION_ATTEMPTS",
    "MAX_WAIT_MINUTES",
    "accepting_from",
    "allocate_token",
    "appointments_payload",
    "authenticate_patient",
    "booked_slots",
    "call_next_token",
    "checkin_status_payload",
    "create_checkin",
    "dashboard_payload",
    "day_bookings",
    "demo_doctor",
    "estimate_wait",
    "get_doctor",
    "get_patient",
    "next_free_slot",
    "onboard_doctor",
    "patient_bookings",
    "patient_transcripts",
    "search_patients",
    "transcripts_for_bookings",
    "update_availability",
    "upsert_patient",
]
