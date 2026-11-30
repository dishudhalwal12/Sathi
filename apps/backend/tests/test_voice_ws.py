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

from app.api.routes.voice import (
    _pcm16_wav,
    _SentenceStream,
    make_ticket,
    split_sentences,
    verify_ticket,
)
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
    assert verify_ticket("s3cret", ticket[:-1] + ("0" if ticket[-1] != "0" else "1")) is None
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


def test_pcm_is_wrapped_in_a_valid_wav_header() -> None:
    wav = _pcm16_wav(b"\x00\x01\x02\x03", 16_000)
    assert wav[:4] == b"RIFF"
    assert wav[8:12] == b"WAVE"
    assert wav[36:40] == b"data"
    assert len(wav) == 44 + 4
    # sample rate lives in the fmt chunk
    assert int.from_bytes(wav[24:28], "little") == 16_000


def test_split_sentences_keeps_hinglish_punctuation() -> None:
    assert split_sentences("Namaste. Kaise hain? Main theek hoon!") == [
        "Namaste.",
        "Kaise hain?",
        "Main theek hoon!",
    ]


def test_sentence_stream_emits_early_and_flushes_the_tail() -> None:
    stream = _SentenceStream()
    assert stream.feed("Aapke liye ") == []
    assert stream.feed("do slot hain. Pehla ") == ["Aapke liye do slot hain."]
    assert stream.feed("subah 10 baje") == []
    assert stream.flush() == ["Pehla subah 10 baje"]


def test_sentence_stream_speaks_the_first_clause_early() -> None:
    stream = _SentenceStream()
    assert stream.feed("Theek hai, Jaipur mein Dr. Nishant Kothari,") == [
        "Theek hai, Jaipur mein Dr. Nishant"
    ]


def test_sentence_stream_breaks_unpunctuated_text() -> None:
    stream = _SentenceStream(max_chars=40)
    chunks = stream.feed("word " * 40)
    assert chunks
    assert all(len(chunk) <= 41 for chunk in chunks)
    assert stream.flush()
