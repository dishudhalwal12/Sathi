"""Clinic API tests: patient signup/login over HTTP, check-in over the service.

The HTTP layer is exercised with an in-memory database (no writes to disk), and
the queue rules are tested against the service because they need a seeded doctor
and a controlled clock-free order.
"""

from __future__ import annotations

from collections.abc import Iterator
from datetime import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.config import Settings
from app.core.exceptions import ClinicClosedError
from app.core.time import today_ist
from app.db.models import Booking, Doctor, Patient
from app.main import create_app
from app.services import clinic
from app.services import db as db_service

MEMORY_URL = "sqlite+aiosqlite://"

PATIENT = {"full_name": "Aarav Gupta", "phone": "9829012345"}


@pytest.fixture()
def client() -> Iterator[TestClient]:
    settings = Settings(
        database_url=MEMORY_URL,
        warm_models=False,
        openrouter_api_key=None,
        llm_model="test/model",
        stt_model="small",
        tts_engine="kokoro",
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


async def _with_db() -> None:
    await db_service.init_db(Settings(database_url=MEMORY_URL, warm_models=False))


def _doctor(**overrides) -> Doctor:
    data = {
        "email": "dr.mahesh@saathi.demo",
        "full_name": "Dr. Mahesh Sharma",
        "clinic_name": "Sharma Family Clinic",
        "specialization": "General Physician",
        "city": "Jaipur",
        "pincode": "302001",
        "address": "MI Road, Near Panch Batti, Jaipur",
        "booking_mode": "TOKEN",
        "open_time": time(9, 0),
        "close_time": time(20, 0),
        "avg_consult_minutes": 10,
        "current_serving_token": 2,
    }
    data.update(overrides)
    return Doctor(**data)


# --- HTTP: patients ----------------------------------------------------------


def test_health_reports_database(client: TestClient) -> None:
    payload = client.get("/api/health").json()
    assert payload["db_ready"] is True
    assert payload["database"]["backend"] == "sqlite"
    assert payload["database"]["clinic_ready"] is True
    assert payload["database"]["missing_tables"] == []
    assert isinstance(payload["stt_ready"], bool)
    assert isinstance(payload["tts_ready"], bool)
    assert set(payload["models_ready"]) == {"stt", "tts"}


def test_signup_is_idempotent(client: TestClient) -> None:
    first = client.post("/api/patients/signup", json=PATIENT)
    second = client.post("/api/patients/signup", json=PATIENT)

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text

    body = first.json()
    assert body["user_code"].startswith("SAATHI-")
    assert body["phone"] == "9829012345"
    assert second.json()["id"] == body["id"]
    assert second.json()["user_code"] == body["user_code"]


def test_signup_normalises_phone(client: TestClient) -> None:
    body = client.post(
        "/api/patients/signup",
        json={"full_name": "Meera Joshi", "phone": "+91 98290-23456"},
    ).json()
    assert body["phone"] == "9829023456"


def test_signup_rejects_invalid_phone(client: TestClient) -> None:
    response = client.post("/api/patients/signup", json={"full_name": "X", "phone": "12345"})
    assert response.status_code == 422


def test_login_accepts_matching_credentials(client: TestClient) -> None:
    patient = client.post("/api/patients/signup", json=PATIENT).json()
    response = client.post(
        "/api/patients/login",
        json={**PATIENT, "user_code": patient["user_code"].lower()},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["patient"]["id"] == patient["id"]
    assert body["recent_bookings"] == []


def test_login_rejects_wrong_code(client: TestClient) -> None:
    client.post("/api/patients/signup", json=PATIENT)
    response = client.post("/api/patients/login", json={**PATIENT, "user_code": "SAATHI-0000"})
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_history_returns_empty_lists(client: TestClient) -> None:
    patient = client.post("/api/patients/signup", json=PATIENT).json()
    body = client.get(f"/api/patients/{patient['id']}/history").json()
    assert body["patient"]["id"] == patient["id"]
    assert body["bookings"] == []
    assert body["transcripts"] == []


def test_history_unknown_patient_is_404(client: TestClient) -> None:
    response = client.get("/api/patients/00000000-0000-4000-8000-000000000000/history")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# --- Service: the queue ------------------------------------------------------


@pytest.mark.asyncio
async def test_token_clinic_issues_sequential_tokens() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor()
            session.add(doctor)
            await session.flush()

            first, patient_one, wait_one = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name="Aarav Gupta",
                phone="9829012345",
                symptoms_summary="bukhar",
                is_postgres=False,
            )
            second, patient_two, _ = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name="Meera Joshi",
                phone="9829023456",
                is_postgres=False,
            )

            assert (first.token_number, second.token_number) == (1, 2)
            assert first.booking_type == "TOKEN"
            assert first.source == "OFFLINE_QR"
            assert first.booking_date == today_ist()
            assert first.checked_in_at is not None
            assert patient_one.user_code.startswith("SAATHI-")
            assert patient_two.id != patient_one.id
            # serving=2, token 1 -> nothing ahead of it.
            assert wait_one == 0
            assert clinic.estimate_wait(doctor, 5) == 30
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_same_patient_reuses_one_record() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor()
            session.add(doctor)
            await session.flush()

            first, patient_one, _ = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name="Aarav Gupta",
                phone="9829012345",
                is_postgres=False,
            )
            second, patient_two, _ = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name="Aarav Gupta",
                phone="+919829012345",
                is_postgres=False,
            )

            assert patient_one.id == patient_two.id
            assert (first.token_number, second.token_number) == (1, 2)
            patients = (await session.execute(select(Patient))).scalars().all()
            assert len(patients) == 1
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_appointment_clinic_hands_out_slots() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(
                booking_mode="APPOINTMENT",
                open_time=time(10, 0),
                close_time=time(12, 0),
                avg_consult_minutes=30,
            )
            session.add(doctor)
            await session.flush()

            first, _, _ = await clinic.create_checkin(
                session, doctor=doctor, full_name="A", phone="9829012345", is_postgres=False
            )
            second, _, _ = await clinic.create_checkin(
                session, doctor=doctor, full_name="B", phone="9829023456", is_postgres=False
            )

            assert first.slot_time == time(10, 0)
            assert second.slot_time == time(10, 30)
            assert first.token_number is None
            assert first.booking_type == "APPOINTMENT"
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_paused_clinic_refuses_walk_ins() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(is_accepting_bookings=False)
            session.add(doctor)
            await session.flush()

            with pytest.raises(ClinicClosedError):
                await clinic.create_checkin(
                    session, doctor=doctor, full_name="A", phone="9829012345", is_postgres=False
                )
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_full_appointment_day_rolls_to_next_day() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(
                booking_mode="APPOINTMENT",
                open_time=time(10, 0),
                close_time=time(10, 30),
                avg_consult_minutes=30,
            )
            session.add(doctor)
            await session.flush()

            first, _, _ = await clinic.create_checkin(
                session, doctor=doctor, full_name="A", phone="9829012345", is_postgres=False
            )
            second, _, _ = await clinic.create_checkin(
                session, doctor=doctor, full_name="B", phone="9829023456", is_postgres=False
            )
            assert second.booking_date > first.booking_date
    finally:
        await db_service.dispose_db()


@pytest.mark.asyncio
async def test_cancelled_slot_becomes_free_again() -> None:
    try:
        await _with_db()
        async with db_service.session_scope() as session:
            doctor = _doctor(
                booking_mode="APPOINTMENT",
                open_time=time(10, 0),
                close_time=time(11, 0),
                avg_consult_minutes=30,
            )
            session.add(doctor)
            await session.flush()

            patient = Patient(user_code="SAATHI-9100", full_name="Slot Holder", phone="9829000000")
            session.add(patient)
            await session.flush()

            booking = Booking(
                patient_id=patient.id,
                doctor_id=doctor.id,
                booking_type="APPOINTMENT",
                source="OFFLINE_QR",
                slot_time=time(10, 0),
                status="CANCELLED",
            )
            session.add(booking)
            await session.flush()

            free = await clinic.next_free_slot(session, doctor, today_ist())
            assert free == time(10, 0)
    finally:
        await db_service.dispose_db()
