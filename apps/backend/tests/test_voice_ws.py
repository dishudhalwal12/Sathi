"""Voice socket: ticket signing/verification (unit).

The frame-level socket behaviour is smoke-tested against a real uvicorn server
(Starlette's TestClient deadlocks on websocket teardown when the handler is still
awaiting receive()).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session as SyncSession

from app.api.routes.voice import make_ticket, verify_ticket
from app.core.config import Settings
from app.core.time import now_ist
from app.db.models import Base, Patient
from app.main import create_app

PATIENT_ID = "a0000000-0000-4000-8000-000000000001"


def _seed(path: Path) -> None:
    engine = create_engine(f"sqlite:///{path}")
    Base.metadata.create_all(engine)
    with SyncSession(engine) as session:
        session.add(Patient(id=PATIENT_ID, user_code="SAATHI-9001", full_name="Aarav Gupta",
                            phone="9829012345", last_city="Jaipur"))
        session.commit()
    engine.dispose()


@pytest.fixture()
def client(tmp_path: Path) -> Iterator[TestClient]:
    db_path = tmp_path / "voice.db"
    _seed(db_path)
    settings = Settings(database_url=f"sqlite+aiosqlite:///{db_path.as_posix()}",
                        warm_models=False, openrouter_api_key=None,
                        tts_engine="kokoro", session_secret="test-secret")
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def test_ticket_roundtrip() -> None:
    ticket, expires = make_ticket("s3cret", PATIENT_ID)
    assert expires > now_ist()
    assert verify_ticket("s3cret", ticket) == PATIENT_ID
    assert verify_ticket("wrong", ticket) is None
    assert verify_ticket("s3cret", ticket[:-2] + "00") is None
    assert verify_ticket("s3cret", None) is None


def test_expired_ticket_is_rejected() -> None:
    ticket, _ = make_ticket("s3cret", PATIENT_ID, ttl=-5)
    assert verify_ticket("s3cret", ticket) is None


def test_ticket_endpoint_requires_a_real_patient(client: TestClient) -> None:
    ok = client.post(f"/api/patients/{PATIENT_ID}/voice-ticket", json={"city": "Jaipur"})
    assert ok.status_code == 200, ok.text
    assert ok.json()["ticket"]
    assert "expires_at" in ok.json()

    missing = client.post(f"/api/patients/{uuid.uuid4()}/voice-ticket", json={})
    assert missing.status_code == 404
