# Saathi — build plans & working state

Two workstreams, two owners, one contract.

| File | Owner | What it is |
| --- | --- | --- |
| [`person-1-build-plan.md`](./person-1-build-plan.md) | **Vishi (Person 1)** | Backend, database, voice pipeline, Docker, deploy. The backend task plan. |
| [`person-2-build-plan.md`](./person-2-build-plan.md) | **Person 2** | The original frontend task brief (from `docs/build-plans`, kept for context). |
| [`person-2-web-phases.md`](./person-2-web-phases.md) | **Person 2** | What was actually built, phase by phase, with completion state. |
| [`prd-status.md`](./prd-status.md) | **Both** | Honest PRD audit: done / left / on-track, verified against the repo. |
| [`voice-ws-contract.md`](./voice-ws-contract.md) | **Both** | Exact `/ws/voice` frames, audio formats, reconnect and interrupt semantics. |
| [`phase-4-bucket-list.md`](./phase-4-bucket-list.md) | **Both** | Inputs required before Phase 4: Supabase, OpenCode Go, models, hosting, contract decisions. |

Spec: [`../SAATHI_PRD_TRD.txt`](../SAATHI_PRD_TRD.txt) (§1–§7).

## Current state (2026-11-30)

- `main` now carries the merged frontend work: Phase 1 (foundation + patient shell),
  Phase 2 (live voice transport + mic), Phase 3 (doctor workspace) and the early walk-in
  check-in page so the QR poster works.
- Supabase is initialized and seeded (6 doctors, 9 bookings, 2 transcripts). OpenCode Go is
  verified with `deepseek-v4.1-flash` (streaming + tool calls). Vishi's backend branch is
  pushed but still partial (patients/check-in/schema only).
- The frontend runs fully in **mock mode** with no backend. Live mode is typed, tested against a
  fake socket, and waits on the clinic backend.
- Vishi's `docs/build-plans` branch (Person 1 plan + `scripts/dev.ps1`) was merged into `main`.
  **As of this merge, no backend clinic code exists on the remote** — only the plan and old
  companion backend. The backend branch (suggested `feat/backend-clinic-api`) must be pushed
  before live integration.
- The exact UI↔backend differences to settle are in
  [`phase-4-bucket-list.md` §2](./phase-4-bucket-list.md#2-contract-reconciliation-before-integration-p0--decide-then-freeze).

## Branches & merge flow

| Branch | Purpose |
| --- | --- |
| `main` | Integration branch. Green CI, both partners pull from here. |
| `feat/backend-clinic-api` *(Vishi)* | Schema, clinic REST, `/ws/voice`, Docker. |
| `feat/web-clinic-phase3` *(Person 2)* | Merged into `main`; kept for review/history. |
| `docs/build-plans` *(Vishi)* | Plans only; merged into `main`. |

Rules:

1. **Never push directly to `main` again.** One PR per epic into `main`; CI must pass.
2. **Do not edit the other owner's folder.** `apps/web/` is Person 2; `apps/backend/`,
   `database/`, `docker-compose.yml` are Person 1. Contract changes are messages + docs edits.
3. **Pull `main` before starting work**, and open the PR early. Keep PRs under ~400 changed lines.
4. **`main` must stay demoable.** A broken backend must not break mock mode; the web app's mock
   switch (`?mock=1`, default) stays available.
5. **Contract first.** `apps/web/lib/types.ts` and `voice-ws-contract.md` are the freeze points.

### Person 1 pull + run (after this merge)

```powershell
git switch main
git pull --ff-only origin main
# own branch for backend work
git switch -c feat/backend-clinic-api
.\scripts\dev.ps1                 # API :8000 + web :3000
cd apps\web; npm run typecheck; npm run build
```

```bash
# macOS/Linux equivalent
git switch main && git pull --ff-only origin main
source scripts/dev-env.sh
./scripts/dev.sh
```

### Person 2 pull + verify

```bash
git switch main && git pull --ff-only origin main
cd apps/web
npm run typecheck
npm run build
```

The web app defaults to mock mode. `?mock=0` turns live mode on; it will show a clear error until
the clinic API and `/ws/voice` are running.

## Judge sentence (unchanged)

> `docker compose up --build` with no `.env` and no API keys must reach
> `http://localhost:3000` with seeded doctors and a working Hindi voice booking.

Anything that does not serve that sentence is optional. Phase 4 is the bridge from the current
mock-complete frontend to that live, zero-key container.

## Open decisions

See [`phase-4-bucket-list.md`](./phase-4-bucket-list.md). The immediate ones:

1. Supabase: **Postgres only** (current plan) or also Auth/Storage?
2. TTS engine: **Kokoro CPU** (judge-safe) or Veena (better prosody, GPU/Apple Silicon).
3. Voice ticket endpoint vs direct `/ws/voice?patient_id=&city=` for the demo.
4. Doctor authentication before a public link, or demo login gated by `ENABLE_DEMO_LOGIN`.
5. Who hosts the long-running backend + domain/TLS for the phone/mic demo.
6. LLM provider: **OpenCode Go for the demo** (already paid), OpenRouter/direct provider for
   production. OpenCode Go requires a custom User-Agent + `x-opencode-session` and is not
   intended for customer-facing app traffic.
