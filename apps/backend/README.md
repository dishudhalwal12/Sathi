# Saathi backend

FastAPI service for **Saathi**, the bilingual (Hindi/English) voice companion:
streaming LLM chat, speech-to-text (faster-whisper + Silero VAD) and text-to-speech
(Kokoro ONNX), plus persisted conversation sessions.

Everything runs CPU-only inside the workspace-local Python 3.12 virtualenv —
no system packages, no global installs, no Docker required for local dev.

## Quick start (local)

```bash
# From the repository root — puts Python 3.12 + repo-local caches on PATH.
source scripts/dev-env.sh

# Install backend deps (already done by scripts/setup.sh on a fresh checkout).
uv pip install -r apps/backend/requirements.txt

# Run the API on http://127.0.0.1:8000
cd apps/backend
../../.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Or use the entry point, which reads `HOST` / `PORT` from the environment:

```bash
cd apps/backend && ../../.venv/bin/python run.py
```

Interactive API docs: <http://127.0.0.1:8000/docs> · Health: `/api/health` ·
Bootstrap config: `/api/config`.

### Configuration

Environment variables are read from the environment and from a repo-root `.env`
(see `apps/backend/.env.example` for the full list). The important ones:

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | *(unset)* | LLM key. Unset ⇒ chat streams a canned demo reply. |
| `LLM_MODEL` | `openai/gpt-4o-mini` | Any OpenRouter model id. |
| `STT_MODEL` | `small` | faster-whisper model name or a local CTranslate2 directory. |
| `TTS_ENGINE` | `auto` | `sarvam` (best Hinglish, key), `edge` (no-key Indian neural), `kokoro` (offline), `auto` picks the best available. |
| `TTS_DEFAULT_VOICE` | `hf_alpha` | Default voice (`hf_*`/`hm_*` are Hindi). |
| `DATABASE_URL` | SQLite in `.cache/saathi/` | Any async SQLAlchemy URL (asyncpg supported). |
| `WARM_MODELS` | `true` | Warm models in background tasks without blocking startup. |

### Models

Model weights live in the repo (gitignored) and are **never** committed:

- **STT** — `Systran/faster-whisper-small`, in the Hugging Face cache at
  `.models/huggingface/hub/`. `.models/huggingface` is `HF_HOME` (set by
  `scripts/dev-env.sh`). Supported model sizes: `tiny`…`large-v3`.
- **TTS** — `.models/kokoro/kokoro-v1.0.int8.onnx` + `.models/kokoro/voices-v1.0.bin`
  (Kokoro v1.0, 54 voices, 24 kHz).

When a model file is missing the API still starts: `/api/health` reports
`models_ready: {stt: false, tts: false}` and the affected endpoint returns a
`503` with the exact path it expected. Models load lazily on first use, or in
background warm-up tasks at startup.

## API surface (all under `/api`)

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/health` | Status, version, model readiness, LLM configured flag. |
| `GET` | `/config` | App name, voices, model names, feature flags. |
| `POST` | `/sessions` | Create a session (`{"title": "..."}` optional). |
| `GET` | `/sessions` | List sessions (newest first, with message counts). |
| `GET` | `/sessions/{id}/messages` | Message history for a session. |
| `DELETE` | `/sessions/{id}` | Delete a session and its history. |
| `POST` | `/chat` | Stream a reply as SSE. |
| `WS` | `/ws/chat` | Same events over a WebSocket. |
| `POST` | `/stt` | Multipart `audio` → transcript + segments. |
| `POST` | `/tts` | `{"text","voice?","speed?"}` → `audio/wav` or `audio/mpeg`. |
| `GET` | `/tts/voices` | Voice catalog. |

### curl examples

```bash
# Health & config
curl -s http://127.0.0.1:8000/api/health | python3 -m json.tool
curl -s http://127.0.0.1:8000/api/config | python3 -m json.tool

# Streaming chat over SSE (works without an API key: canned demo reply)
curl -N -X POST http://127.0.0.1:8000/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Namaste, aaj main thoda akela feel kar raha hoon."}]}'
# data: {"type": "token", "text": "Main "}
# data: {"type": "token", "text": "yahin hoon, "}
# ...
# data: {"type": "done"}

# Persisted chat: create a session first, then pass its id
SID=$(curl -s -X POST http://127.0.0.1:8000/api/sessions \
  -H 'Content-Type: application/json' -d '{"title":"Morning check-in"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["id"])')
curl -N -X POST http://127.0.0.1:8000/api/chat \
  -H 'Content-Type: application/json' \
  -d "{\"session_id\":\"$SID\",\"messages\":[{\"role\":\"user\",\"content\":\"Hi Saathi\"}]}"
curl -s "http://127.0.0.1:8000/api/sessions/$SID/messages" | python3 -m json.tool

# WebSocket chat
python - <<'PY'
import asyncio, json, websockets
async def main():
    async with websockets.connect("ws://127.0.0.1:8000/api/ws/chat") as ws:
        await ws.send(json.dumps({"type": "user", "text": "Hello Saathi"}))
        while True:
            event = json.loads(await ws.recv())
            print(event)
            if event["type"] in {"done", "error"}:
                break
asyncio.run(main())
PY

# Speech-to-text
curl -s -X POST http://127.0.0.1:8000/api/stt \
  -F "audio=@sample.wav" | python3 -m json.tool

# Text-to-speech (writes a playable WAV)
curl -s -X POST http://127.0.0.1:8000/api/tts \
  -H 'Content-Type: application/json' \
  -d '{"text":"Namaste, main Saathi hoon.","voice":"hf_alpha","speed":1.0}' \
  -o reply.wav

# Voice catalog
curl -s http://127.0.0.1:8000/api/tts/voices | python3 -m json.tool
```

### Streaming contract

SSE frames are `data: <json>` lines:

```text
data: {"type":"token","text":"…"}     # repeated
data: {"type":"done","message_id":"…"} # message_id only when persisted
data: {"type":"error","message":"…"}   # terminal error, if any
```

The WebSocket emits the identical JSON objects (plus `{"type":"pong"}` in reply
to `{"type":"ping"}`). When `OPENROUTER_API_KEY` is unset — or the provider is
unreachable before the first token — the stream degrades to a warm bilingual
canned reply clearly labelled as demo mode, so the UI never goes dead.

## Tests & linting

```bash
uv pip install -r apps/backend/requirements-dev.txt
cd apps/backend && ../../.venv/bin/python -m pytest && ../../.venv/bin/ruff check app
```

## Docker

```bash
docker build -t saathi-api apps/backend
docker run --rm -p 8000:8000 \
  -v "$PWD/.models/huggingface:/models/huggingface:ro" \
  -v "$PWD/.models/kokoro:/models/kokoro:ro" \
  -e OPENROUTER_API_KEY="$OPENROUTER_API_KEY" \
  saathi-api
```

Weights are mounted rather than baked into the image; the container expects the
same `.models` layout (`huggingface/hub`, `kokoro/`).

## Layout

```text
apps/backend/
├── app/
│   ├── main.py              # create_app factory + lifespan wiring
│   ├── core/                # settings, logging, domain errors
│   ├── api/
│   │   ├── deps.py          # service/db dependencies
│   │   └── routes/          # health, config, sessions, chat, stt, tts
│   ├── services/            # llm.py, stt.py, tts.py, db.py
│   ├── schemas/             # pydantic request/response models
│   ├── prompts/system.py    # Saathi persona + safety rules
│   └── db/models.py         # Session + Message tables
├── run.py                   # python run.py (HOST/PORT env)
├── Dockerfile
├── .env.example
└── requirements.txt / requirements-dev.txt / requirements-veena.txt
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `/api/stt` → 503 "model … not found locally" | Download `Systran/faster-whisper-<STT_MODEL>` into `.models/huggingface/hub` (dev-env sets `HF_HOME`). |
| `/api/tts` → 503 "model files are missing" | Set `TTS_ENGINE=auto` (Edge/Sarvam) or put the Kokoro files in `.models/kokoro/`. |
| Chat always returns demo replies | Set `OPENROUTER_API_KEY` (and optionally `LLM_MODEL`) in the repo-root `.env`. |
| `models_ready` false right after boot | Models are warmed in the background; re-check `/api/health` after a few seconds. |
| Download stalls at a few MB with no output | A killed run left `.models/huggingface/hub/.locks` behind; `scripts/download_models.py` clears it on start (delete it manually if you interrupted a run mid-download). |
