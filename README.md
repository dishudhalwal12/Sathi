<div align="left">
    <picture>
        <img alt="Saathi app icon" src="apps/web/public/pwa-192x192.png" width="96" height="96">
    </picture>

<h1>Saathi</h1>

[![MIT Licensed](https://img.shields.io/badge/license-MIT-brightgreen.svg?style=flat-square)](LICENSE)
[![CI](https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml/badge.svg)](https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml)

</div>

Saathi is the reception desk for a small clinic. A patient speaks Hindi or English, and Saathi books an appointment, adds them to a doctor's token queue, or shows the 108 emergency notice. Doctors use the same app to call the next patient, check appointments, search call transcripts and print a walk-in QR poster.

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

## Configuration

The Docker stack runs without a `.env` file or API keys. Copy `.env.example` to `.env` only when you need to change a default or add a provider key.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | unset | Adds a real LLM. Without it, the deterministic receptionist still books. |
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

Open `/doctor` and pick a seeded doctor to see the live queue, appointments, patient calls and the printable QR poster.

## What it does

- Patient voice reception on `/patient` with push-to-talk, a live transcript, a text fallback, booking cards and the emergency notice.
- A clinic agent that books slots, allocates token numbers and answers questions about doctors and timings. The mock mode runs the same flows in the browser without a backend.
- A doctor dashboard on `/doctor` with the queue, call-next, appointments, patient search, transcripts, QR poster and clinic settings.
- Walk-in check-in on `/checkin/[doctorId]` with a token or slot ticket and queue polling on `/token`.
- An installable PWA with a hand-written service worker and an offline shell.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Static landing page |
| `/patient` | Patient voice and text reception |
| `/doctor` | Doctor dashboard |
| `/checkin/[doctorId]` | Walk-in check-in |
| `/token` | Ticket status after check-in |

## Documentation

- [`docs/README.md`](docs/README.md): build plans, current state and open decisions.
- [`docs/voice-ws-contract.md`](docs/voice-ws-contract.md): `/ws/voice` frames, audio formats and reconnect rules.
- [`apps/web/README.md`](apps/web/README.md): frontend routes, design system and mock flows.
- [`apps/backend/README.md`](apps/backend/README.md): API surface, models and backend tests.
- [`database/README.md`](database/README.md): schema, Supabase setup and seed data.

## Testing

```bash
./scripts/check.sh
```

That runs the backend byte-compile, Ruff and pytest, then the web typecheck and production build. Use `./scripts/check.sh --backend` or `--web` for one half.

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

## Project structure

```text
.
├── apps/
│   ├── backend/            # FastAPI, clinic API, voice pipeline
│   └── web/                # Next.js 15 App Router PWA
├── database/               # init.sql and seed_demo.sql
├── docker/                 # web Dockerfile
├── docs/                   # plans, contracts and status
├── scripts/                # setup, up, dev, check, models, clean
├── docker-compose.yml      # db, migrate, api and web services
└── .env.example
```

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
