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


async def next_free_slot(session: AsyncSession, doctor: Doctor, day: date) -> time | None:
    """First open slot of the day, or ``None`` when the day is full."""
    taken = await booked_slots(session, doctor_id=doctor.id, day=day)
    for slot in slot_times(doctor.open_time, doctor.close_time, doctor.avg_consult_minutes):
        if slot not in taken:
            return slot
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
    patient = await upsert_patient(session, full_name=full_name, phone=phone)

    for attempt in range(MAX_ALLOCATION_ATTEMPTS):
        if doctor.booking_mode == "TOKEN":
            token_number = await allocate_token(
                session, doctor_id=doctor.id, day=day, is_postgres=is_postgres
            )
            slot_time = None
        else:
            slot_time = await next_free_slot(session, doctor, day)
            if slot_time is None:
                raise ClinicClosedError(
                    f"{doctor.clinic_name} has no appointment slots left today."
                )
            token_number = None

        booking = Booking(
            patient_id=patient.id,
            doctor_id=doctor.id,
            booking_date=day,
            booking_type=doctor.booking_mode,
            source="OFFLINE_QR",
            token_number=token_number,
            slot_time=slot_time,
            symptoms_summary=(symptoms_summary or None),
            status="CONFIRMED",
            attendee_name=patient.full_name,
            checked_in_at=now_ist(),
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


__all__ = [
    "DEFAULT_HISTORY_LIMIT",
    "MAX_ALLOCATION_ATTEMPTS",
    "MAX_WAIT_MINUTES",
    "accepting_from",
    "allocate_token",
    "authenticate_patient",
    "booked_slots",
    "checkin_status_payload",
    "create_checkin",
    "estimate_wait",
    "get_doctor",
    "get_patient",
    "next_free_slot",
    "patient_bookings",
    "patient_transcripts",
    "upsert_patient",
]
