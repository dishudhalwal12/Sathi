"""Doctor workspace endpoints: demo login, dashboard, queue, slots, search.

The app runs on a file-backed SQLite database so the fixture can seed it with a
plain synchronous engine *before* the TestClient's event loop exists — no engine
is ever shared across loops.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from datetime import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session as SyncSession

from app.core.config import Settings
from app.core.time import now_ist, today_ist
from app.db.models import Base, Booking, Doctor, Patient
from app.main import create_app

TOKEN_DOCTOR = "11111111-1111-1111-1111-111111111101"
APPOINTMENT_DOCTOR = "11111111-1111-1111-1111-111111111102"


def _seed(path: Path) -> None:
    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    today = today_ist()

    with SyncSession(engine) as session:
        session.add_all(
            [
                Doctor(
                    id=TOKEN_DOCTOR,
                    email="dr.mahesh@saathi.demo",
                    full_name="Dr. Mahesh Sharma",
                    clinic_name="Sharma Family Clinic",
                    specialization="General Physician",
                    city="Jaipur",
                    pincode="302001",
                    address="MI Road, Near Panch Batti, Jaipur",
                    booking_mode="TOKEN",
                    open_time=time(9, 0),
                    close_time=time(20, 0),
                    avg_consult_minutes=10,
                    current_serving_token=2,
                ),
                Doctor(
                    id=APPOINTMENT_DOCTOR,
                    email="dr.nishant@saathi.demo",
                    full_name="Dr. Nishant Kothari",
                    clinic_name="Kothari Dental Studio",
                    specialization="Dentist",
                    city="Jaipur",
                    pincode="302015",
                    address="Tonk Road, Malviya Nagar, Jaipur",
                    booking_mode="APPOINTMENT",
                    open_time=time(10, 0),
                    close_time=time(19, 0),
                    avg_consult_minutes=30,
                ),
                Patient(
                    id=str(uuid.uuid4()),
                    user_code="SAATHI-9001",
                    full_name="Aarav Gupta",
                    phone="9829012345",
                    last_city="Jaipur",
                ),
                Patient(
                    id=str(uuid.uuid4()),
                    user_code="SAATHI-9002",
                    full_name="Meera Joshi",
                    phone="9829023456",
                    last_city="Jaipur",
                ),
            ]
        )
        session.flush()

        patients = {p.user_code: p for p in session.query(Patient).all()}
        aarav, meera = patients["SAATHI-9001"], patients["SAATHI-9002"]

        session.add_all(
            [
                Booking(
                    id=str(uuid.uuid4()),
                    patient_id=aarav.id,
                    doctor_id=TOKEN_DOCTOR,
                    booking_date=today,
                    booking_type="TOKEN",
                    source="OFFLINE_QR",
                    token_number=1,
                    status="COMPLETED",
                    symptoms_summary="bukhar",
                ),
                Booking(
                    id=str(uuid.uuid4()),
                    patient_id=meera.id,
                    doctor_id=TOKEN_DOCTOR,
                    booking_date=today,
                    booking_type="TOKEN",
                    source="ONLINE_VOICE",
                    token_number=2,
                    status="IN_PROGRESS",
                    called_at=now_ist(),
                ),
                Booking(
                    id=str(uuid.uuid4()),
                    patient_id=aarav.id,
                    doctor_id=TOKEN_DOCTOR,
                    booking_date=today,
                    booking_type="TOKEN",
                    source="ONLINE_TEXT",
                    token_number=3,
                    status="CONFIRMED",
                ),
                Booking(
                    id=str(uuid.uuid4()),
                    patient_id=meera.id,
                    doctor_id=APPOINTMENT_DOCTOR,
                    booking_date=today,
                    booking_type="APPOINTMENT",
                    source="ONLINE_VOICE",
                    slot_time=time(11, 0),
                    status="CONFIRMED",
                ),
            ]
        )
        session.commit()
    engine.dispose()


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    db_path = tmp_path / "doctors.db"
    _seed(db_path)
    settings = Settings(
        database_url=f"sqlite+aiosqlite:///{db_path.as_posix()}",
        warm_models=False,
        openrouter_api_key=None,
        llm_model="test/model",
        stt_model="small",
        tts_engine="kokoro",
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def test_demo_login_returns_seeded_clinics(client: TestClient) -> None:
    token_clinic = client.post("/api/doctors/demo-login", json={"booking_mode": "TOKEN"})
    assert token_clinic.status_code == 200, token_clinic.text
    assert token_clinic.json()["id"] == TOKEN_DOCTOR
    assert token_clinic.json()["booking_mode"] == "TOKEN"

    # `mode` is accepted as the legacy alias.
    appointment = client.post("/api/doctors/demo-login", json={"mode": "APPOINTMENT"})
    assert appointment.status_code == 200
    assert appointment.json()["id"] == APPOINTMENT_DOCTOR


def test_dashboard_shape_and_kpis(client: TestClient) -> None:
    body = client.get(f"/api/doctors/{TOKEN_DOCTOR}/dashboard").json()

    assert body["date"] == today_ist().isoformat()
    assert body["doctor"]["full_name"] == "Dr. Mahesh Sharma"
    assert body["doctor"]["open_time"] == "09:00"
    assert body["kpis"]["currently_serving_token"] == 2
    assert body["kpis"]["total_visits"] == 3
    assert body["kpis"]["walkin_count"] == 1
    assert body["kpis"]["online_count"] == 2
    assert body["kpis"]["completed_count"] == 1
    assert body["next_token_number"] == 4
    assert body["now_serving"]["booking"]["token_number"] == 2
    assert body["now_serving"]["patient"]["user_code"] == "SAATHI-9002"
    assert [entry["booking"]["token_number"] for entry in body["queue"]] == [2, 3]


def test_queue_next_advances_exactly_once(client: TestClient) -> None:
    first = client.post(f"/api/doctors/{TOKEN_DOCTOR}/queue/next").json()
    assert first["now_serving"]["booking"]["token_number"] == 3
    assert first["doctor"]["current_serving_token"] == 3
    assert first["kpis"]["completed_count"] == 2

    # Nothing left to call: the chair is empty but the previous patient is done.
    second = client.post(f"/api/doctors/{TOKEN_DOCTOR}/queue/next").json()
    assert second["now_serving"] is None
    assert second["kpis"]["completed_count"] == 3


def test_appointments_grid_marks_booked_slot(client: TestClient) -> None:
    body = client.get(f"/api/doctors/{APPOINTMENT_DOCTOR}/appointments").json()

    assert body["date"] == today_ist().isoformat()
    assert len(body["slots"]) == 18  # 10:00 -> 19:00 in 30-minute steps
    assert body["slots"][0]["time"] == "10:00"

    booked = [slot for slot in body["slots"] if slot["status"] == "booked"]
    assert len(booked) == 1
    assert booked[0]["time"] == "11:00"
    assert booked[0]["patient_name"] == "Meera Joshi"


def test_patient_search_by_phone_and_name(client: TestClient) -> None:
    by_phone = client.get(f"/api/doctors/{TOKEN_DOCTOR}/patients", params={"q": "9829012345"}).json()
    assert [hit["patient"]["user_code"] for hit in by_phone["results"]] == ["SAATHI-9001"]
    assert by_phone["results"][0]["visit_count"] == 2

    by_name = client.get(f"/api/doctors/{TOKEN_DOCTOR}/patients", params={"q": "meera"}).json()
    assert by_name["results"][0]["patient"]["full_name"] == "Meera Joshi"

    empty = client.get(f"/api/doctors/{TOKEN_DOCTOR}/patients", params={"q": "  "}).json()
    assert empty["results"] == []


def test_availability_patch_toggles_bookings(client: TestClient) -> None:
    response = client.patch(
        f"/api/doctors/{TOKEN_DOCTOR}/availability",
        json={"is_accepting_bookings": False, "avg_consult_minutes": 20},
    )
    assert response.status_code == 200, response.text
    assert response.json()["is_accepting_bookings"] is False
    assert response.json()["avg_consult_minutes"] == 20

    status_body = client.get(f"/api/checkin/{TOKEN_DOCTOR}/status").json()
    assert status_body["is_accepting_bookings"] is False


def test_onboard_is_idempotent_on_email(client: TestClient) -> None:
    payload = {
        "email": "dr.new@saathi.demo",
        "full_name": "Dr. New Clinic",
        "clinic_name": "New Care",
        "specialization": "General Physician",
        "city": "Jaipur",
        "pincode": "302001",
        "address": "Somewhere in Jaipur",
        "consultation_fee": 400,
        "booking_mode": "TOKEN",
        "working_days": ["Mon", "Tue"],
        "open_time": "10:00",
        "close_time": "14:00",
        "avg_consult_minutes": 15,
    }
    first = client.post("/api/doctors/onboard", json=payload)
    second = client.post("/api/doctors/onboard", json=payload)
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["id"] == second.json()["id"]
    assert first.json()["open_time"] == "10:00"


def test_unknown_doctor_is_404(client: TestClient) -> None:
    response = client.get("/api/doctors/00000000-0000-4000-8000-000000000000/dashboard")
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"
