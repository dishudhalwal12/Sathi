"""Clinic schema + queue invariant tests (in-memory SQLite, no server needed).

These cover the parts of Person 1's plan that must never regress:
the ORM and ``database/init.sql`` agree on shape, a token cannot duplicate,
and a booking cannot be half-token/half-slot.

The database is in-memory on purpose: the suite writes nothing to disk, so it is
fast and works on locked-down machines and in CI alike.
"""

from __future__ import annotations

import uuid
from datetime import time

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, normalise_database_url
from app.core.ids import is_valid_user_code, new_user_code, normalise_user_code
from app.core.time import today_ist, is_open_now, now_ist, slot_times, to_hhmm, today_ist
from app.db.models import Booking, Doctor, Patient
from app.services import db as db_service

#: Empty path = in-memory; ``engine_kwargs`` pins a StaticPool so every session
#: sees the same database.
MEMORY_URL = "sqlite+aiosqlite://"


async def _with_db() -> Settings:
    settings = Settings(database_url=MEMORY_URL, warm_models=False)
    await db_service.init_db(settings)
    return settings


def _doctor(**overrides) -> Doctor:
    data = {
        "email": f"{uuid.uuid4().hex[:8]}@saathi.demo",
        "full_name": "Dr. Mahesh Sharma",
        "clinic_name": "Sharma Family Clinic",
        "specialization": "General Physician",
        "city": "Jaipur",
        "pincode": "302001",
        "address": "MI Road, Near Panch Batti, Jaipur",
        "booking_mode": "TOKEN",
    }
    data.update(overrides)
    return Doctor(**data)


def _patient(**overrides) -> Patient:
    data = {
        "user_code": new_user_code(),
        "full_name": "Aarav Gupta",
        "phone": f"98{uuid.uuid4().int % 10**8:08d}",
        "last_city": "Jaipur",
    }
    data.update(overrides)
    return Patient(**data)


# --- URL normalisation -------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("postgres://u:p@h:5432/db", "postgresql+asyncpg://u:p@h:5432/db"),
        ("postgresql://u:p@h:5432/db", "postgresql+asyncpg://u:p@h:5432/db"),
        ("postgresql+asyncpg://u:p@h:6543/db", "postgresql+asyncpg://u:p@h:6543/db"),
        ("sqlite:///./data/x.db", "sqlite+aiosqlite:///./data/x.db"),
        ("sqlite+aiosqlite:///./data/x.db", "sqlite+aiosqlite:///./data/x.db"),
        ("", ""),
    ],
)
def test_database_url_normalisation(raw: str, expected: str) -> None:
    assert normalise_database_url(raw) == expected


def test_pooler_and_ssl_detection() -> None:
    pooled = Settings(
        database_url=(
            "postgresql+asyncpg://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres"
        )
    )
    session_mode = Settings(
        database_url=(
            "postgresql+asyncpg://postgres.ref:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
        )
    )
    local = Settings(database_url="postgresql+asyncpg://saathi:saathi@db:5432/saathi")

    assert pooled.is_pooled_database is True
    pooled_args = db_service.engine_kwargs(pooled)["connect_args"]
    assert pooled_args["statement_cache_size"] == 0
    assert pooled_args["ssl"] == "require"

    # Session mode keeps prepared statements and still needs TLS.
    assert session_mode.is_pooled_database is False
    session_args = db_service.engine_kwargs(session_mode)["connect_args"]
    assert "statement_cache_size" not in session_args
    assert session_args["ssl"] == "require"

    # The compose network is plaintext.
    assert "ssl" not in db_service.engine_kwargs(local).get("connect_args", {})


def test_masked_url_hides_password() -> None:
    masked = db_service.mask_url("postgresql+asyncpg://u:supersecret@h:5432/db")
    assert "supersecret" not in masked
    assert "***" in masked


def test_sqlite_memory_uses_static_pool() -> None:
    kwargs = db_service.engine_kwargs(Settings(database_url=MEMORY_URL))
    assert kwargs["poolclass"].__name__ == "StaticPool"


# --- Identifiers -------------------------------------------------------------


def test_user_code_shape_and_normalisation() -> None:
    code = new_user_code()
    assert code.startswith("SAATHI-")
    assert is_valid_user_code(code)
    assert normalise_user_code(f"  {code.lower()}  ") == code
    assert normalise_user_code("4821") == "SAATHI-4821"
    assert not is_valid_user_code("SAATHI-abc")


# --- Time helpers ------------------------------------------------------------


def test_slot_grid() -> None:
    slots = slot_times("10:00", "19:00", 30)
    assert len(slots) == 18
    assert slots[0] == time(10, 0)
    assert slots[-1] == time(18, 30)
    assert to_hhmm(slots[1]) == "10:30"


def test_slot_grid_rejects_bad_windows() -> None:
    with pytest.raises(ValueError):
        slot_times("18:00", "10:00", 30)
    with pytest.raises(ValueError):
        slot_times("10:00", "12:00", 0)


def test_open_now() -> None:
    from app.core.time import combine_ist

    noon = combine_ist(today_ist(), time(12, 0))
    assert is_open_now("09:00", "20:00", now=noon) is True
    assert is_open_now("00:00", "00:01", now=noon) is False


def test_now_ist_is_timezone_aware() -> None:
    moment = now_ist()
    assert moment.tzinfo is not None
    assert moment.utcoffset() is not None


# --- Schema round-trip -------------------------------------------------------


@pytest.mark.asyncio
async def test_booking_roundtrip() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor()
            patient = _patient()
            session.add_all([doctor, patient])
            await session.flush()

            booking = Booking(
                patient_id=patient.id,
                doctor_id=doctor.id,
                booking_type="TOKEN",
                source="OFFLINE_QR",
                token_number=1,
                symptoms_summary="bukhar do din se",
                status="CONFIRMED",
            )
            session.add(booking)
            await session.flush()
            booking_id, doctor_id = booking.id, doctor.id

        async with db_service.session_scope() as session:
            stored = await session.get(Booking, booking_id)
            assert stored is not None
            assert stored.token_number == 1
            assert stored.booking_date == today_ist()
            assert stored.slot_time is None
            assert stored.status == "CONFIRMED"

            owner = await session.get(Doctor, doctor_id)
            assert owner is not None
            assert owner.working_days == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            assert owner.current_serving_token == 0
            assert owner.is_accepting_bookings is True
            assert owner.open_time == time(9, 0)
            assert owner.close_time == time(18, 0)
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_duplicate_token_is_rejected() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor, patient = _doctor(), _patient()
            session.add_all([doctor, patient])
            await session.flush()
            session.add(
                Booking(
                    patient_id=patient.id,
                    doctor_id=doctor.id,
                    booking_type="TOKEN",
                    source="OFFLINE_QR",
                    token_number=7,
                )
            )
            await session.flush()
            doctor_id, patient_id = doctor.id, patient.id

        with pytest.raises(IntegrityError):
            async with db_service.session_scope() as session:
                session.add(
                    Booking(
                        patient_id=patient_id,
                        doctor_id=doctor_id,
                        booking_type="TOKEN",
                        source="ONLINE_VOICE",
                        token_number=7,
                    )
                )
                await session.flush()
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_appointment_requires_slot() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(booking_mode="APPOINTMENT")
            patient = _patient()
            session.add_all([doctor, patient])
            await session.flush()
            doctor_id, patient_id = doctor.id, patient.id

        with pytest.raises(IntegrityError):
            async with db_service.session_scope() as session:
                session.add(
                    Booking(
                        patient_id=patient_id,
                        doctor_id=doctor_id,
                        booking_type="APPOINTMENT",
                        source="ONLINE_VOICE",
                        slot_time=None,
                    )
                )
                await session.flush()
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_appointment_booking_stores_slot() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(booking_mode="APPOINTMENT", avg_consult_minutes=30)
            patient = _patient()
            session.add_all([doctor, patient])
            await session.flush()

            session.add(
                Booking(
                    patient_id=patient.id,
                    doctor_id=doctor.id,
                    booking_type="APPOINTMENT",
                    source="ONLINE_VOICE",
                    slot_time=time(11, 30),
                )
            )
            await session.flush()

        async with db_service.session_scope() as session:
            rows = (await session.execute(select(Booking))).scalars().all()
            assert len(rows) == 1
            assert rows[0].slot_time == time(11, 30)
            assert rows[0].token_number is None
    finally:
        await db_service.dispose_db()
