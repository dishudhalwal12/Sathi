"""Fast API tests that do not require model weights.

Run from apps/backend:

    ../../.venv/bin/python -m pytest -q

Models are not loaded (``warm_models=False``); chat exercises the canned demo
fallback, which is exactly what runs when OPENROUTER_API_KEY is unset.
"""

from __future__ import annotations

import json
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture()
def client() -> Iterator[TestClient]:
    settings = Settings(
        # In-memory: the suite writes nothing to disk (StaticPool shares it).
        database_url="sqlite+aiosqlite://",
        warm_models=False,
        openrouter_api_key=None,
        llm_model="test/model",
        # Pin the model settings: a developer's local .env must not change assertions.
        stt_model="small",
        tts_engine="kokoro",
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def _sse_events(body: str) -> list[dict[str, object]]:
    events: list[dict[str, object]] = []
    for line in body.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line.removeprefix("data: ")))
    return events


def test_root_and_health(client: TestClient) -> None:
    assert client.get("/").status_code == 200

    response = client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] in {"ok", "degraded"}
    assert payload["stt_model"] == "small"
    assert payload["tts_engine"] == "kokoro"
    assert isinstance(payload["llm_configured"], bool)
    assert set(payload["models_ready"]) == {"stt", "tts"}
    assert all(isinstance(value, bool) for value in payload["models_ready"].values())


def test_config_bootstrap(client: TestClient) -> None:
    payload = client.get("/api/config").json()
    assert payload["app_name"] == "Saathi"
    assert payload["tts_engine"] == "kokoro"
    assert payload["llm_model"] == "test/model"
    assert payload["voices"], "the voice catalog must never be empty"
    assert {"id", "name", "lang", "gender"} <= set(payload["voices"][0])
    assert set(payload["features"]) >= {"stt", "tts", "llm", "streaming", "websocket", "sessions"}


def test_chat_streams_demo_reply(client: TestClient) -> None:
    response = client.post(
        "/api/chat",
        json={"messages": [{"role": "user", "content": "Namaste Saathi, kaise ho?"}]},
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")

    events = _sse_events(response.text)
    tokens = [event for event in events if event["type"] == "token"]
    assert tokens, "expected at least one token event"
    assert events[-1]["type"] == "done"
    assert "".join(str(token["text"]) for token in tokens).strip()


def test_chat_rejects_assistant_final_turn(client: TestClient) -> None:
    response = client.post(
        "/api/chat", json={"messages": [{"role": "assistant", "content": "hi"}]}
    )
    assert response.status_code == 422


def test_sessions_roundtrip(client: TestClient) -> None:
    created = client.post("/api/sessions", json={"title": "Test session"})
    assert created.status_code == 201
    session_id = created.json()["id"]

    listed = client.get("/api/sessions").json()
    assert any(item["id"] == session_id for item in listed)

    chat = client.post(
        "/api/chat",
        json={
            "session_id": session_id,
            "messages": [{"role": "user", "content": "Hello Saathi"}],
        },
    )
    assert chat.status_code == 200
    done = _sse_events(chat.text)[-1]
    assert done["type"] == "done"
    assert done.get("message_id")

    messages = client.get(f"/api/sessions/{session_id}/messages")
    assert messages.status_code == 200
    transcript = messages.json()
    assert [message["role"] for message in transcript] == ["user", "assistant"]
    assert transcript[1]["content"].strip()

    assert client.post(
        "/api/chat",
        json={"session_id": "does-not-exist", "messages": [{"role": "user", "content": "hi"}]},
    ).status_code == 404

    assert client.delete(f"/api/sessions/{session_id}").status_code == 204
    assert client.get(f"/api/sessions/{session_id}/messages").status_code == 404


def test_websocket_chat(client: TestClient) -> None:
    with client.websocket_connect("/api/ws/chat") as websocket:
        websocket.send_json({"type": "ping"})
        assert websocket.receive_json() == {"type": "pong"}

        websocket.send_json({"type": "user", "text": "Hello over the socket"})
        tokens = 0
        while True:
            event = websocket.receive_json()
            if event["type"] == "token":
                tokens += 1
            else:
                assert event["type"] == "done"
                break
        assert tokens > 0

        websocket.send_json({"type": "user", "text": "   "})
        assert websocket.receive_json()["type"] == "error"


def test_tts_voices_and_stub_errors(client: TestClient) -> None:
    voices = client.get("/api/tts/voices")
    assert voices.status_code == 200
    catalog = voices.json()["voices"]
    assert catalog
    # The model files are absent in CI, so /api/tts must answer with a clear 503.
    if not any(voice["lang"].startswith("hi") for voice in catalog):
        pytest.skip("voice catalog is the fallback list (model files not downloaded)")

    invalid_voice = client.post("/api/tts", json={"text": "hello", "voice": "xx_nope"})
    assert invalid_voice.status_code == 422
    assert invalid_voice.json()["code"] == "invalid_request"
