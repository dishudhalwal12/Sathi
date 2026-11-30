# Saathi

<p align="center">
  <img src="apps/web/public/pwa-192x192.png" alt="Saathi icon" width="96" height="96" />
</p>

<p align="center">
  <strong>Your everyday companion — speak in Hindi or English, get a warm voice back.</strong><br />
  Installable PWA · multilingual voice · local-first · 100% workspace-isolated
</p>

<p align="center">
  <a href="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-6d5dfc.svg" /></a>
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-15-black.svg" />
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.165-009688.svg" />
</p>

---

> **Clinic build in progress.** Person 2's unified clinic web app is being rebuilt on
> `feat/web-clinic-phase1` from `SAATHI_PRD_TRD.txt` — see
> [`apps/web/README.md`](apps/web/README.md) and
> [`docs/person-2-web-phases.md`](docs/person-2-web-phases.md). The backend/API sections
> below still describe the voice-companion service Person 1 is replacing; they are not
> the current frontend contract.

## What this is

Saathi is a **voice-first companion PWA**:

```
 🎙️ speak (Hindi / English)
        │  MediaRecorder → POST /api/stt
        ▼
 ┌─────────────────┐      ┌──────────────────┐      ┌─────────────────┐
 │  Next.js 15 PWA │ ───► │  FastAPI backend │ ───► │    OpenRouter   │
 │  (apps/web)     │ ◄─── │  (apps/backend)  │ ◄─── │  (any LLM)      │
 └─────────────────┘  SSE └──────────────────┘      └─────────────────┘
        │                    │            │
        │  POST /api/tts     │            │  SQLite / Postgres
        ▼                    ▼            ▼
   🔊 Kokoro ONNX      faster-whisper   chat history
      (local, CPU)      + Silero VAD
```

- **Speech-to-text:** `faster-whisper` (multilingual, Silero VAD) — runs locally on CPU.
- **Text-to-speech:** `kokoro-onnx` (8 voices, CPU, no espeak/ffmpeg system deps — the wheels bundle them).
- **LLM:** any OpenRouter model (OpenAI-compatible); without a key the API streams a friendly fallback so demos never break.
- **PWA:** installable on iOS/Android/desktop, offline app shell, hand-written service worker.

> **Optional expressive TTS:** a Veena stack (`torch` + MPS/fp16) is available for Apple Silicon
> machines — see [`apps/backend/requirements-veena.txt`](apps/backend/requirements-veena.txt).

## Quick start

```bash
./scripts/setup.sh          # toolchain + deps + models, all inside this folder
source scripts/dev-env.sh   # node / npm / uv / python / gh on PATH
./scripts/dev.sh            # API :8000 + PWA :3000
```

First run downloads ~600 MB of model weights into `./.models/` (Kokoro TTS + Whisper small STT).
Skip it with `./scripts/setup.sh --skip-models` if you only need the API/UI.

Open **http://localhost:3000**, then:

| Task | Where |
| --- | --- |
| API docs (Swagger) | http://localhost:8000/docs |
| Health check | http://localhost:8000/api/health |
| Add your LLM key | copy `.env.example` → `.env`, set `OPENROUTER_API_KEY` |
| Test on your phone | scan the QR on the home screen (same Wi-Fi) |

## Self-contained by design

**Nothing is installed globally.** Every tool, package, cache, credential and model
weight lives inside this folder — `Move to Bin` truly means *gone*.

| Path | Contents | Typical size |
| --- | --- | --- |
| `.tools/` | Node 26, npm, uv, managed Python 3.12, gh | ~450 MB |
| `.venv/` | FastAPI backend virtualenv | ~290 MB |
| `apps/web/node_modules/` | Next.js frontend dependencies | ~350 MB |
| `.models/` | Whisper + Kokoro weights | ~640 MB |
| `.cache/` | pip / uv / npm caches, gh credentials, XDG dirs | 30 MB – 400 MB |

How it stays contained:

- `scripts/dev-env.sh` exports `VIRTUAL_ENV`, `HF_HOME`, `TORCH_HOME`, `PIP_CACHE_DIR`,
  `UV_CACHE_DIR`, `XDG_CACHE_HOME`, `npm_config_cache`, `GH_CONFIG_DIR` into the repo.
- `.tools/bin/{uv,gh,pnpm}` are **shims** that set the same paths — a bare
  `.tools/bin/uv pip install` still cannot escape.
- `.venv` ships a generated `sitecustomize.py`, so *any* Python started from the venv
  defaults its model/cache dirs into `.models/` and `.cache/`.
- `apps/web/.npmrc` points npm's cache at `../../.cache/npm`.
- Git credentials are repo-local (`.git/config`), not `~/.gitconfig`.

Audit it any time:

```bash
./scripts/footprint.sh          # fails if anything was written outside the folder
./scripts/footprint.sh --fix    # removes small leftovers
```

The only small thing that can live outside is the GitHub token in the macOS **Keychain**
(~0.3 KB, a credential — remove with `security delete-generic-password -s 'gh:github.com'`).

### Docker's disk is the one big exception

Images, build cache and the Postgres volume live in Docker Desktop's own VM disk
(`~/Library/Containers/com.docker.docker`), which macOS reports as **System Data** — not
inside this folder, so dragging the folder to the Bin does not free it. A few
`docker compose build` runs can leave **10–20 GB of build cache** there. Reclaim it with:

```bash
./scripts/clean.sh --docker     # prunes build cache + unused images/volumes
```

Your running stack and the `saathi_db` volume are kept. The next build re-downloads pip
wheels and the Whisper/Kokoro weights. To uninstall for good:
`docker system prune -af --volumes`, then remove Docker Desktop itself.

## Models

```bash
./scripts/models.sh            # Kokoro int8 + Whisper small (default, ~600 MB)
./scripts/models.sh --large    # + faster-whisper-large-v3-turbo (host only)
./scripts/models.sh --veena    # + Veena TTS + SNAC codec (optional)
./scripts/models.sh --verify   # report what is present
```

| Model | Location | Used by |
| --- | --- | --- |
| `Systran/faster-whisper-small` | `.models/huggingface/` | STT (default, CPU) |
| `mobiuslabsgmbh/faster-whisper-large-v3-turbo` | `.models/huggingface/` | STT (optional, host) |
| `kokoro-v1.0.int8.onnx` + `voices-v1.0.bin` | `.models/kokoro/` | TTS (default) |
| `maya-research/veena-tts` + `hubert…/snac_24khz` | `.models/huggingface/` | TTS (optional `TTS_ENGINE=veena`) |

## API

Base URL `http://localhost:8000` — interactive docs at `/docs`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | status, model readiness, LLM configured |
| `GET` | `/api/config` | app/tts/stt/llm config + voice list |
| `POST` | `/api/chat` | SSE token stream (`data: {"type":"token"…}`) |
| `WS` | `/api/ws/chat` | bidirectional chat socket |
| `POST` | `/api/stt` | multipart `audio` → transcript (+ VAD segments) |
| `POST` | `/api/tts` | `{text, voice?, speed?}` → `audio/wav` |
| `GET` | `/api/tts/voices` | available voices |
| `POST`/`GET` | `/api/sessions` | create/list conversations |
| `GET` | `/api/sessions/{id}/messages` | conversation history |

```bash
curl -s http://localhost:8000/api/health | jq
curl -N -X POST http://localhost:8000/api/chat \
  -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"Namaste, kaise ho?"}]}'
curl -s -X POST http://localhost:8000/api/tts \
  -H 'content-type: application/json' \
  -d '{"text":"Namaste! Main Saathi hoon."}' -o reply.wav
```

## Project structure

```
.
├── apps/
│   ├── backend/            # FastAPI + faster-whisper + kokoro-onnx
│   │   ├── app/            # config, api routes, services, schemas, prompts
│   │   ├── tests/          # pytest suite
│   │   ├── requirements*.txt
│   │   └── Dockerfile
│   └── web/                # Next.js 15 App Router PWA
│       ├── app/            # routes: /, /chat, /settings, /offline
│       ├── components/     # ui, chat, pwa, layout
│       ├── hooks/  lib/    # api client, recorder, health, tts, theme
│       └── public/         # PWA icons + service worker
├── scripts/                # setup, dev, check, models, footprint, clean, login
├── docker/                 # web Dockerfile (api has its own)
├── docker-compose.yml      # full stack in containers
├── .models/  .venv/  .cache/  .tools/     # generated, git-ignored
└── .env.example
```

## Scripts

| Script | What it does |
| --- | --- |
| `./scripts/setup.sh` | Install toolchain + Python/Node deps + models (all local) |
| `./scripts/up.sh` | One-click Docker demo (`up.ps1` / `up.cmd` on Windows) |
| `./scripts/dev.sh` | Run API + PWA together (`--api-only`, `--web-only`) |
| `./scripts/check.sh` | Backend lint/compile/tests + web typecheck/build |
| `./scripts/models.sh` | Download/verify model weights into `.models/` |
| `./scripts/footprint.sh` | Audit the machine for writes outside this folder |
| `./scripts/clean.sh` | Reclaim space (`--build`, `--deps`, `--models`, `--docker`, `--all`) |
| `./scripts/login.sh` | GitHub auth with credentials inside `.cache/gh` |

## One-click demo (Docker)

The only prerequisite is [Docker Desktop](https://www.docker.com/products/docker-desktop/)
(any OS). No Python, no Node, no `.env`, no API keys — the API image bakes Whisper
and Kokoro, the database schema is applied automatically, and the receptionist
still books when no LLM key is present.

| OS | Do this |
| --- | --- |
| **Windows** | Double-click `scripts\up.cmd` — or run `.\scripts\up.ps1` |
| **macOS / Linux** | `./scripts/up.sh` |

What the launcher does, in order:

1. Checks Docker Desktop is installed and running, with Compose v2.
2. Picks free ports (reusing 3000/8000 when they are free) so an existing dev
   server or local Postgres cannot break the start.
3. Builds the two images — the first run downloads the model weights once,
   every later run is cached.
4. Starts `db` → schema/seed (`migrate`) → `api` → `web`, and waits until
   `/api/health` reports `clinic_ready`, `stt_ready` and `tts_ready`.
5. Opens **http://localhost:3000**.

```bash
./scripts/up.sh --no-build   # skip the build on later runs
./scripts/up.sh --fresh      # reset the database volume and reseed
./scripts/up.sh --down       # stop everything
docker compose logs -f       # follow logs
```

Under the hood it is still plain Compose, so `docker compose up -d --build` also
works. Ports are configurable (`API_PORT=8001 WEB_PORT=3001 ./scripts/up.sh`);
the database port is intentionally **not** published — use
`docker compose exec db psql -U saathi -d saathi`.

Each start refreshes the demo cohort (`SAATHI-9001…9005` and their bookings) so
the doctor dashboard and token queue always look alive; set `SEED_DEMO=false` to
keep the database exactly as it is.

> Docker images live in Docker's own VM disk, not inside this folder. After a
> full reset (`docker compose down -v --rmi all`) run
> `docker system prune -af --volumes` to reclaim the space.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). TL;DR:

```bash
git switch -c feat/my-feature
./scripts/check.sh
git commit -m "feat(chat): add typing indicator"
git push -u origin feat/my-feature && gh pr create --fill
```

## License

[MIT](LICENSE) © Saathi contributors
