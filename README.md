<p align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=0:6D5DFC,100:FF7A59&height=130&section=header" alt="Saathi banner" width="100%" />
</p>

<p align="center">
  <img src="apps/web/public/pwa-192x192.png" alt="Saathi logo" width="112" />
</p>

<h1 align="center">Saathi</h1>

<p align="center">
  <a href="https://github.com/dishudhalwal12/Sathi">
    <img src="https://readme-typing-svg.demolab.com?font=Inter&weight=600&size=24&duration=3000&pause=900&color=6D5DFC&center=true&vCenter=true&width=780&lines=Voice+reception+for+small+clinics;Hindi+%2B+English+in+one+conversation;Appointments%2C+token+queues%2C+walk-ins;Runs+without+an+LLM+key" alt="Saathi: voice reception for small clinics" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=20232A" alt="React 19" />
  <img src="https://img.shields.io/badge/FastAPI-0.165-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI 0.165" />
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose" />
</p>

<p align="center">
  <a href="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml"><img src="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-6D5DFC?style=for-the-badge" alt="MIT license" /></a>
  <a href="https://github.com/dishudhalwal12/Sathi/stargazers"><img src="https://img.shields.io/github/stars/dishudhalwal12/Sathi?style=for-the-badge&color=FF7A59" alt="GitHub stars" /></a>
  <a href="https://github.com/dishudhalwal12/Sathi/forks"><img src="https://img.shields.io/github/forks/dishudhalwal12/Sathi?style=for-the-badge&color=18181B" alt="GitHub forks" /></a>
  <a href="https://github.com/dishudhalwal12/Sathi/commits/main"><img src="https://img.shields.io/github/last-commit/dishudhalwal12/Sathi?style=for-the-badge&color=6D5DFC" alt="Last commit" /></a>
</p>

<p align="center">
  <a href="#quick-start"><img src="https://img.shields.io/badge/Quick_start-6D5DFC?style=for-the-badge" alt="Quick start" /></a>
  <a href="#features"><img src="https://img.shields.io/badge/Features-FF7A59?style=for-the-badge" alt="Features" /></a>
  <a href="#api"><img src="https://img.shields.io/badge/API-18181B?style=for-the-badge" alt="API" /></a>
  <a href="docs/README.md"><img src="https://img.shields.io/badge/Docs-6D5DFC?style=for-the-badge" alt="Documentation" /></a>
</p>

## What is Saathi?

Saathi is a voice receptionist for small clinics in India. A patient opens the app, taps the orb and speaks in Hindi, English or a mix of both. Saathi finds the right doctor, books a slot, or issues a token for the walk-in queue. If the patient describes an emergency, it stops the booking flow and shows the 108 instruction.

The same app gives the clinic a doctor dashboard for the live queue, appointments, patient calls and a printable QR poster. A patient who scans the poster can check in from their phone and watch the ticket update on its own.

The demo runs without an LLM key, a model download or a `.env` file. The deterministic receptionist handles the booking path, and the voice stack falls back to local Whisper and Kokoro.

> **Try it in one command:** `./scripts/up.sh` starts the Docker stack and opens `http://localhost:3000`.

## Features

| Area | What it does |
| --- | --- |
| Voice reception | Push-to-talk recording, live transcript, text fallback, barge-in and reconnect |
| Booking | Finds a doctor by city or speciality, checks open slots, confirms and writes a booking |
| Token queue | Issues unique daily tokens, shows the current token and an estimated wait |
| Safety | Matches emergency phrases in Hindi, English and Hinglish before the model runs, and handles negation |
| Doctor dashboard | Live queue, call-next, appointments, patient search, call transcripts, QR poster and settings |
| Voice commands | The doctor dictates a schedule change or a patient name with Wispr Flow; the API turns the sentence into a confirmable change |
| Walk-in check-in | QR form, token or slot ticket, and a status page with polling |
| PWA | Installable shell, offline page and self-hosted fonts |

## Doctor voice commands (Wispr Flow)

The dashboard has no second microphone. Wispr Flow types the doctor's speech into a focused
text field, and the clinic turns that sentence into a typed change — which is what the
hackathon is about: dictation as the interface, not as another recording widget.

- **Clinic Settings → Availability.** The doctor says *"I am not available on Sunday and
  Monday, open 10 to 5"*. The API answers with a preview: the days that go off, the new hours,
  and a before/after ledger. Nothing is written until **Apply changes**, which sends the same
  `PATCH /availability` the manual form uses, so the queue, the walk-in QR page and the patient
  app see it on their next poll.
- **Patients & Calls.** The doctor says *"Meera Joshi ki history dikhao"*, the name is
  extracted, the search runs and the record opens with its visits and AI call transcript.

Understanding is deterministic first: a small English/Hinglish/Devanagari grammar covers days,
ranges, hours and pause/resume with no API key and no network. Only a sentence it cannot parse
is sent to the configured model, and the model's answer is validated against the same weekday
vocabulary before it can reach a schedule. `POST /api/doctors/{id}/command` previews; nothing in
that path writes to the database.

## How it works

```mermaid
flowchart LR
    subgraph Client
        L["Landing /"]
        P["Patient /patient"]
        D["Doctor /doctor"]
        C["Check-in /checkin/:id"]
        T["Ticket /token"]
    end

    subgraph API["FastAPI"]
        R["REST /api"]
        W["WS /ws/voice"]
        A["Clinic agent"]
        S["Safety filter"]
    end

    subgraph Speech
        STT["faster-whisper + VAD"]
        TTS["Kokoro, Sarvam or Edge"]
    end

    DB[("Postgres or SQLite")]
    LLM["Optional LLM"]

    P -->|REST| R
    P -->|audio| W
    W -->|text and voice| P
    D --> R
    C --> R
    T --> R
    W --> S
    S --> A
    A --> DB
    A -. tool calls .-> LLM
    W --> STT
    W --> TTS
```

The browser sends recorded audio over `/ws/voice`. The backend transcribes it, runs the safety filter, lets the clinic agent book or answer, then streams text and PCM audio back on the same socket. REST endpoints cover signup, doctor lookup, check-in, queue status and history.

## Voice loop

```mermaid
sequenceDiagram
    actor Patient
    participant Web as Next.js PWA
    participant API as FastAPI
    participant STT as Whisper
    participant Agent as Clinic agent
    participant TTS as TTS engine

    Patient->>Web: Tap Ask and speak
    Web->>API: WS /ws/voice audio chunks
    API->>STT: Transcribe
    STT-->>API: Hindi or English text
    API->>Agent: Detect emergency, book or answer
    Agent-->>API: Reply text and booking
    API->>TTS: Synthesize reply
    TTS-->>API: PCM audio
    API-->>Web: assistant_message, audio_chunk, audio_end
    Web-->>Patient: Streamed voice and transcript
```

## Screens

| Route | What the user sees |
| --- | --- |
| `/` | Static landing page with links to the patient and doctor flows |
| `/patient` | Voice orb, transcript, auth modal, booking card, text input and the 108 notice |
| `/doctor` | Demo login, live queue, appointments, patients, QR poster and clinic settings |
| `/checkin/[doctorId]` | Walk-in form and a token or slot ticket |
| `/token` | Ticket status with queue polling |

## Tech stack

| Layer | Stack |
| --- | --- |
| Web | Next.js 15 App Router, React 19, Tailwind CSS v4, TypeScript |
| API | FastAPI 0.165, Pydantic v2, async SQLAlchemy |
| Speech | faster-whisper small int8, Silero VAD, Kokoro ONNX, optional Sarvam and Edge TTS |
| Agent | Deterministic state machine with optional OpenRouter or OpenCode tool calling |
| Data | PostgreSQL 16 in Docker, SQLite for local development, Supabase supported |
| Delivery | Docker Compose, GitHub Actions and a prebuilt API image on GHCR |

## Requirements

- Docker Desktop for the one-click stack on Windows, macOS or Linux.
- Node.js 20.19 or newer and Python 3.12 for local development without Docker. `scripts/setup.sh` installs its own copies inside the repository.
- Microphone access needs `localhost` or HTTPS. Browsers block the mic on a plain HTTP LAN address.

## Installation

Clone the repository and start the stack:

```bash
git clone https://github.com/dishudhalwal12/Sathi.git
cd Sathi
./scripts/up.sh
```

On Windows, double-click `START-WINDOWS.cmd` or run `scripts\up.ps1`. On macOS, `START-MAC.command` runs the same launcher as `./scripts/up.sh`.

The launcher starts Docker when it is installed but asleep, pulls `ghcr.io/dishudhalwal12/saathi-api:latest`, builds the web image for the ports it picked, applies the database schema, waits for `/api/health` and opens the browser. A first run takes 2 to 4 minutes, mostly for the image pull. Later runs take seconds. If the pull fails, the launcher falls back to a local build.

For local development without Docker:

```bash
./scripts/setup.sh
source scripts/dev-env.sh
./scripts/dev.sh
```

`setup.sh` installs Node, npm, uv, Python 3.12 and the model weights under `.tools/`, `.venv/`, `.cache/` and `.models/`. Nothing goes into a global prefix. The model download is about 600 MB; `./scripts/setup.sh --skip-models` skips it when you only need the API and UI.

The toolchain stays inside the checkout. `scripts/footprint.sh` audits the machine for writes outside the repository, and `scripts/clean.sh` removes build output, dependencies, models or Docker cache when you need the space back.

## Configuration

The Docker stack runs without a `.env` file or API keys. Copy `.env.example` to `.env` only when you need to change a default or add a provider key.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | unset | Adds a real LLM. Without it, the deterministic receptionist still books. |
| `OPENCODE_API_KEY` | unset | Alternative provider for the clinic agent. |
| `DATABASE_URL` | SQLite in `./data` | Postgres URL for hosted use. Docker sets its own. |
| `STT_MODEL` | `Systran/faster-whisper-small` | Whisper weights used by the API. |
| `TTS_ENGINE` | `auto` | One of `sarvam`, `edge`, `kokoro` or `auto`. |
| `NEXT_PUBLIC_USE_MOCKS` | `true` | In-browser mock backend for the web app. Docker sets it to `false`. |
| `SEED_DEMO` | `true` | Refreshes the demo doctors and bookings on each Docker start. |
| `API_PORT` / `WEB_PORT` | `8000` / `3000` | Published ports for the Docker stack. |

The full list with comments is in `.env.example`.

## Quick start

Open <http://localhost:3000>. The landing page links to the patient and doctor screens.

To try the patient flow:

1. Open `/patient` and choose "Try the demo patient: Rohit Sharma".
2. Send `Dentist ke liye appointment chahiye`.
3. Reply `Haan, book kar do`. A booking card shows the confirmed slot.
4. Send `Bukhar aur kamzori hai` to join Dr. Mahesh's token queue.
5. Send `seene mein dard aur saans nahi aa rahi` to see the 108 notice.

Open `/doctor` and pick a seeded doctor to see the live queue, appointments, patient calls and the printable QR poster. The seeded data includes six clinics in Jaipur and Delhi.

## API

Base URL `http://localhost:8000`. Interactive docs live at `/docs`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Status, model readiness and database health |
| `GET` | `/api/config` | App, voice and feature configuration |
| `POST` | `/api/patients/signup` | Create a patient |
| `POST` | `/api/patients/login` | Find an existing patient |
| `GET` | `/api/patients/{id}/history` | Patient bookings and calls |
| `POST` | `/api/patients/{id}/voice-ticket` | Short-lived ticket for the voice socket |
| `POST` | `/api/doctors/demo-login` | One-click login into a seeded clinic |
| `POST` | `/api/doctors/onboard` | Register a clinic |
| `GET` | `/api/doctors/{id}/dashboard` | Queue, appointments and patient data |
| `PATCH` | `/api/doctors/{id}/availability` | Bookings, hours, fee and clinic mode |
| `POST` | `/api/doctors/{id}/queue/next` | Call the next token |
| `GET` | `/api/doctors/{id}/appointments` | Slot grid for one day |
| `GET` | `/api/doctors/{id}/patients` | Search patients by name, mobile or Saathi ID |
| `POST` | `/api/doctors/{id}/command` | Interpret one dictated sentence: a schedule preview or a patient lookup |
| `POST` | `/api/checkin/{doctorId}` | Walk-in check-in |
| `GET` | `/api/checkin/{doctorId}/status` | Queue status for a ticket |
| `WS` | `/ws/voice` | Bidirectional voice session |
| `POST` | `/api/stt` | Transcribe an audio file |
| `POST` | `/api/tts` | Synthesize speech |
| `GET` | `/api/tts/voices` | Available voices |

```bash
curl -s http://localhost:8000/api/health | jq
curl -s http://localhost:8000/api/config | jq
```

## Project structure

```text
.
├── apps/
│   ├── backend/            # FastAPI, clinic API, voice pipeline
│   │   ├── app/            # routes, services, schemas, prompts
│   │   ├── tests/          # pytest suite
│   │   └── Dockerfile
│   └── web/                # Next.js 15 App Router PWA
│       ├── app/            # landing, patient, doctor, check-in, token
│       ├── components/     # patient, doctor and UI primitives
│       ├── hooks/          # voice call, recorder, dashboard, appointments
│       ├── lib/            # API client, mock data, audio, voice transport
│       └── public/         # icons, fonts, service worker, landing assets
├── database/               # init.sql and seed_demo.sql
├── docker/                 # web Dockerfile
├── docs/                   # voice contract and technical notes
├── scripts/                # setup, up, dev, check, models, clean
├── docker-compose.yml      # db, migrate, api and web services
└── .env.example
```

## Models

Model weights stay in `.models/` and are never committed.

| Model | Location | Used by |
| --- | --- | --- |
| `Systran/faster-whisper-small` | `.models/huggingface/` | Speech to text, CPU |
| `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin` | `.models/kokoro/` | Offline text to speech |
| `maya-research/veena-tts` | `.models/huggingface/` | Optional expressive TTS on Apple Silicon |

```bash
./scripts/models.sh            # download the default models
./scripts/models.sh --verify   # report what is present
./scripts/models.sh --large    # add faster-whisper-large-v3-turbo
./scripts/models.sh --veena    # add Veena TTS and the SNAC codec
```

When a model is missing, the API still starts. `/api/health` reports the missing part, and the affected endpoint returns a 503 with the path it expected.

## Scripts

| Script | What it does |
| --- | --- |
| `./scripts/setup.sh` | Install the toolchain, dependencies and models inside the repository |
| `./scripts/up.sh` | Start the Docker stack and open the browser |
| `./scripts/dev.sh` | Run the API and web app together |
| `./scripts/check.sh` | Run backend and web quality gates |
| `./scripts/models.sh` | Download or verify model weights |
| `./scripts/footprint.sh` | Audit writes outside the repository |
| `./scripts/clean.sh` | Reclaim space from builds, dependencies or Docker |
| `./scripts/login.sh` | GitHub auth with credentials under `.cache/gh` |

## Testing

```bash
./scripts/check.sh
```

That runs the backend byte-compile, Ruff and pytest, then the web typecheck and production build. Use `./scripts/check.sh --backend` or `--web` for one half.

The same checks run in GitHub Actions on every push to `main` and every pull request.

## Docker stack

```bash
./scripts/up.sh --rebuild    # build both images locally
./scripts/up.sh --no-pull    # offline: never contact the registry
./scripts/up.sh --fresh      # reset the database volume and reseed
./scripts/up.sh --down       # stop the stack
docker compose logs -f       # follow logs
```

Ports are configurable with `API_PORT` and `WEB_PORT`. The database port is not published; use `docker compose exec db psql -U saathi -d saathi`.

Apple Silicon builds the API image locally instead of pulling the amd64 image, because Whisper and Kokoro are slow under emulation. Docker images and the Postgres volume live in Docker's VM disk. `./scripts/clean.sh --docker` reclaims that space and keeps the running stack.

## If the one-click start fails

| Symptom | Fix |
| --- | --- |
| Docker is not installed | Install Docker Desktop, open it once, then re-run. Windows needs WSL 2. |
| Docker did not become ready | Open Docker Desktop and wait for "Engine running", then re-run. |
| Docker is in Windows-containers mode | Switch to Linux containers from the tray menu. |
| The image pull fails | The launcher falls back to a local build, or run `--rebuild`. |
| The build runs out of memory | Give Docker Desktop at least 4 GB of memory and 20 GB of disk. |
| Port 3000 or 8000 is busy | Nothing to do. The launcher picks the next free port. |

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md).

```bash
git switch -c feat/my-feature
./scripts/check.sh
git commit -m "feat(chat): add typing indicator"
git push -u origin feat/my-feature && gh pr create --fill
```

## License

[MIT](LICENSE)
