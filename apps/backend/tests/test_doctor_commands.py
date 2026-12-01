"""Doctor command tests: the dictation grammar and the preview/confirm contract.

Wispr Flow types a sentence into the dashboard, so the interesting behaviour is
pure text in, structured change out. The parser is tested without a database; the
endpoint tests prove a preview never writes and that a confirmed patch lands.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import time
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.db.models import Doctor
from app.main import create_app
from app.services import doctor_commands
from app.services.doctor_commands import human_days, parse_command

ONBOARD = {
    "email": "dr.voice@saathi.demo",
    "full_name": "Dr. Voice Test",
    "clinic_name": "Voice Care Clinic",
    "specialization": "General Physician",
    "city": "Jaipur",
    "pincode": "302001",
    "address": "MI Road, Jaipur",
    "consultation_fee": 400,
    "booking_mode": "TOKEN",
    "working_days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    "open_time": "09:00",
    "close_time": "20:00",
    "avg_consult_minutes": 15,
}


def _doctor(**overrides: Any) -> Doctor:
    data: dict[str, Any] = {
        "email": "dr.voice@saathi.demo",
        "full_name": "Dr. Voice Test",
        "clinic_name": "Voice Care Clinic",
        "specialization": "General Physician",
        "city": "Jaipur",
        "pincode": "302001",
        "address": "MI Road, Jaipur",
        "booking_mode": "TOKEN",
        "working_days": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
        "open_time": time(9, 0),
        "close_time": time(20, 0),
        "avg_consult_minutes": 15,
        "is_accepting_bookings": True,
    }
    data.update(overrides)
    return Doctor(**data)


@contextmanager
def _running(**overrides: Any) -> Iterator[TestClient]:
    """A test app whose LLM is off unless a test asks for it."""
    values: dict[str, Any] = {
        "database_url": "sqlite+aiosqlite://",
        "warm_models": False,
        "openrouter_api_key": None,
        "opencode_api_key": None,
        "llm_model": "test/model",
        "stt_model": "small",
        "tts_engine": "kokoro",
    }
    values.update(overrides)
    with TestClient(create_app(Settings(**values))) as client:
        yield client


def _clinic(client: TestClient) -> dict[str, Any]:
    response = client.post("/api/doctors/onboard", json=ONBOARD)
    assert response.status_code == 200, response.text
    return response.json()


# --- The grammar -------------------------------------------------------------


@pytest.mark.parametrize(
    ("sentence", "expected_days"),
    [
        ("I am not available on Sunday and Monday", ["Tue", "Wed", "Thu", "Fri", "Sat"]),
        ("Sunday and Monday off", ["Tue", "Wed", "Thu", "Fri", "Sat"]),
        ("not available monday to wednesday", ["Thu", "Fri", "Sat"]),
        ("I will not come on Monday, Tuesday", ["Wed", "Thu", "Fri", "Sat"]),
        ("no clinic on Friday", ["Mon", "Tue", "Wed", "Thu", "Sat"]),
        ("available only on Monday and Tuesday", ["Mon", "Tue"]),
        ("मैं सोमवार और मंगलवार नहीं आऊंगा", ["Wed", "Thu", "Fri", "Sat"]),
    ],
)
def test_days_off_are_removed(sentence: str, expected_days: list[str]) -> None:
    result = parse_command(sentence, _doctor())

    assert result.intent == "availability"
    assert result.patch is not None
    assert result.patch["working_days"] == expected_days
    assert result.changes[0]["field"] == "working_days"


def test_range_can_add_the_weekend() -> None:
    result = parse_command("Monday se Sunday tak available", _doctor())

    assert result.patch is not None
    assert result.patch["working_days"] == list(doctor_commands.DAY_ORDER)


@pytest.mark.parametrize(
    ("sentence", "expected"),
    [
        ("open 10 to 5", {"open_time": "10:00", "close_time": "17:00"}),
        ("open from 10 am to 5 pm", {"open_time": "10:00", "close_time": "17:00"}),
        ("clinic 9:30 se 1:30 tak", {"open_time": "09:30", "close_time": "13:30"}),
        ("दस बजे से पांच बजे तक खुला रहेगा", {"open_time": "10:00", "close_time": "17:00"}),
    ],
)
def test_hours_are_read_as_a_clinic_day(sentence: str, expected: dict[str, str]) -> None:
    result = parse_command(sentence, _doctor())

    assert result.intent == "availability"
    assert result.patch is not None
    for field, value in expected.items():
        assert result.patch[field] == value


def test_hours_and_days_in_one_sentence() -> None:
    result = parse_command("Sunday chutti, Monday se Friday 10 se 5 tak", _doctor())

    assert result.patch == {"open_time": "10:00", "close_time": "17:00"}


def test_pause_and_resume() -> None:
    paused = parse_command("bookings band kar do", _doctor())
    assert paused.patch == {"is_accepting_bookings": False}

    resumed = parse_command("resume bookings", _doctor(is_accepting_bookings=False))
    assert resumed.patch == {"is_accepting_bookings": True}


def test_single_day_off_pauses_bookings_with_a_note() -> None:
    result = parse_command("I am not available tomorrow", _doctor())

    assert result.patch == {"is_accepting_bookings": False}
    assert "weekly" in result.message


def test_already_matching_schedule_is_not_a_patch() -> None:
    doctor = _doctor(working_days=["Mon", "Tue", "Wed", "Thu", "Fri"])
    result = parse_command("not available on Sunday", doctor)

    assert result.intent == "availability"
    assert result.patch is None
    assert "already matches" in result.message


def test_empty_schedule_is_refused() -> None:
    doctor = _doctor(working_days=["Mon"])
    result = parse_command("not available on Monday", doctor)

    assert result.patch is None
    assert "at least one open day" in result.message


def test_impossible_hours_are_refused() -> None:
    result = parse_command("open 5 to 10", _doctor())

    assert result.patch is None
    assert "closing has to come after opening" in result.message


@pytest.mark.parametrize(
    ("sentence", "query"),
    [
        ("find patient Meera Joshi", "Meera Joshi"),
        ("Meera Joshi ki history dikhao", "Meera Joshi"),
        ("show me the records of Ramesh ji", "Ramesh"),
        ("search 9829012345", "9829012345"),
    ],
)
def test_patient_commands_extract_only_the_name(sentence: str, query: str) -> None:
    result = parse_command(sentence, _doctor())

    assert result.intent == "patient_search"
    assert result.patient_query == query
    assert result.patch is None


def test_patient_command_without_a_name_asks_again() -> None:
    result = parse_command("find patient", _doctor())

    assert result.intent == "patient_search"
    assert result.patient_query == ""


def test_unrelated_sentence_changes_nothing() -> None:
    result = parse_command("hello there, how is the weather", _doctor())

    assert result.intent == "unknown"
    assert result.patch is None
    assert result.changes == []


def test_human_days_reads_naturally() -> None:
    assert human_days(["Mon", "Sun"]) == "Monday and Sunday"
    assert human_days(["Mon", "Tue", "Wed", "Thu", "Fri"]) == "Monday to Friday"
    assert human_days(doctor_commands.DAY_ORDER) == "all seven days"


# --- The endpoint ------------------------------------------------------------


def test_command_previews_without_writing() -> None:
    with _running() as client:
        clinic = _clinic(client)
        response = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "I am not available on Sunday and Monday"},
        )

        assert response.status_code == 200, response.text
        body = response.json()
        assert body["intent"] == "availability"
        assert body["used_llm"] is False
        assert body["patch"]["working_days"] == ["Tue", "Wed", "Thu", "Fri", "Sat"]
        assert body["changes"] == [
            {
                "field": "working_days",
                "label": "Working days",
                "before": "Mon, Tue, Wed, Thu, Fri, Sat",
                "after": "Tue, Wed, Thu, Fri, Sat",
            }
        ]

        # A preview must not touch the database.
        dashboard = client.get(f"/api/doctors/{clinic['id']}/dashboard").json()
        assert dashboard["doctor"]["working_days"] == ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


def test_confirmed_patch_changes_the_clinic_in_real_time() -> None:
    with _running() as client:
        clinic = _clinic(client)
        preview = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "open 10 to 5, closed on Sunday"},
        ).json()

        applied = client.patch(
            f"/api/doctors/{clinic['id']}/availability", json=preview["patch"]
        )
        assert applied.status_code == 200, applied.text
        assert applied.json()["open_time"] == "10:00"
        assert applied.json()["close_time"] == "17:00"

        # The walk-in QR page reads the same row, so the change is live there too.
        status_body = client.get(f"/api/checkin/{clinic['id']}/status").json()
        assert status_body["doctor"]["open_time"] == "10:00"


def test_command_returns_a_patient_name_for_the_search_box() -> None:
    with _running() as client:
        clinic = _clinic(client)
        body = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "Meera Joshi ki history dikhao"},
        ).json()

        assert body["intent"] == "patient_search"
        assert body["patient_query"] == "Meera Joshi"
        assert body["patch"] is None


def test_command_without_a_key_stays_deterministic() -> None:
    with _running() as client:
        clinic = _clinic(client)
        body = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "please do something with my schedule"},
        ).json()

        assert body["intent"] == "unknown"
        assert body["used_llm"] is False


def test_unknown_doctor_is_404() -> None:
    with _running() as client:
        response = client.post(
            "/api/doctors/00000000-0000-4000-8000-000000000000/command",
            json={"text": "not available on Sunday"},
        )
        assert response.status_code == 404
        assert response.json()["code"] == "not_found"


def test_blank_text_is_rejected() -> None:
    with _running() as client:
        clinic = _clinic(client)
        response = client.post(f"/api/doctors/{clinic['id']}/command", json={"text": "   "})
        assert response.status_code == 422


# --- The LLM fallback --------------------------------------------------------


async def _fake_llm(self: Any, **_: Any) -> str:
    return json.dumps(
        {
            "intent": "availability",
            "working_days": ["Mon", "Tue", "Wed", "Thu", "Fri"],
            "open_time": None,
            "close_time": None,
            "is_accepting_bookings": None,
            "patient_query": None,
        }
    )


def test_llm_fallback_is_validated_before_it_is_trusted(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "app.services.clinic_llm.ClinicLLMService.complete_text", _fake_llm, raising=True
    )
    with _running(openrouter_api_key="test-key", llm_provider="openrouter") as client:
        clinic = _clinic(client)
        body = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "कृपया मेरा शेड्यूल बदल दीजिए"},
        ).json()

        assert body["intent"] == "availability"
        assert body["used_llm"] is True
        assert body["patch"]["working_days"] == ["Mon", "Tue", "Wed", "Thu", "Fri"]


def test_llm_answers_cannot_invent_days(monkeypatch: pytest.MonkeyPatch) -> None:
    async def _bad_days(self: Any, **_: Any) -> str:
        return json.dumps(
            {
                "intent": "availability",
                "working_days": ["Funday", "mon"],
                "open_time": "25:99",
                "close_time": None,
            }
        )

    monkeypatch.setattr(
        "app.services.clinic_llm.ClinicLLMService.complete_text", _bad_days, raising=True
    )
    with _running(openrouter_api_key="test-key", llm_provider="openrouter") as client:
        clinic = _clinic(client)
        body = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "hmm make it nicer"},
        ).json()

        assert body["patch"] is not None
        assert body["patch"]["working_days"] == ["Mon"]
        assert "open_time" not in body["patch"]


def test_llm_garbage_falls_back_to_the_deterministic_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _not_json(self: Any, **_: Any) -> str:
        return "Sure! I have updated your availability."

    monkeypatch.setattr(
        "app.services.clinic_llm.ClinicLLMService.complete_text", _not_json, raising=True
    )
    with _running(openrouter_api_key="test-key", llm_provider="openrouter") as client:
        clinic = _clinic(client)
        body = client.post(
            f"/api/doctors/{clinic['id']}/command",
            json={"text": "hmm make it nicer"},
        ).json()

        assert body["intent"] == "unknown"
        assert body["used_llm"] is False
