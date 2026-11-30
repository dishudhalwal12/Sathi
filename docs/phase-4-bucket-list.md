# Phase 4 — inputs & bucket list (planning only)

**Do not start Phase 4 coding until the P0 inputs below are in place.**
This file is the hand-off checklist: what the product needs, what only you can provide,
and what must be decided before the real integration begins.

**Current state:** Phases 1–3 are implemented in `apps/web` and are demoable in mock mode.
The clinic backend has **not** been pushed to the remote yet. Vishi's remote branch
`docs/build-plans` contained only the Person 1 plan and `scripts/dev.ps1`; it was merged into
`main` as a docs merge. The actual backend work must arrive on a branch (for example
`feat/backend-clinic-api`) before live integration can be verified.

---

## 0. Priority order

| Priority | Meaning |
| --- | --- |
| **P0** | Required before Phase 4 code can be verified. Without it, we can only build against mocks. |
| **P1** | Required before a public/live demo link. |
| **P2** | Required before submission polish (video, deck, final QA). |

---

## 1. GitHub / backend hand-off (P0)

- [ ] Vishi pushes his backend work to a named remote branch (not only `docs/build-plans`).
      Suggested: `feat/backend-clinic-api`.
- [ ] That branch includes `database/init.sql`, the ORM models, clinic routers and
      `WS /ws/voice` (or an explicit "these are still missing" list).
- [ ] Vishi pulls `main` after this merge and runs the web app locally.
- [ ] We agree on the contract reconciliation in §2 below, in writing.
- [ ] CI is green on `main` and on the backend PR.

**Do not open one giant PR for the whole backend.** One PR per epic (schema, patients/check-in,
doctors/queue, voice) keeps review and CI useful.

---

## 2. Contract reconciliation before integration (P0 — decide, then freeze)

The UI is already coded against `apps/web/lib/types.ts`. Vishi's plan §5 has a slightly
different shape. These are the exact differences to settle:

| # | Area | UI expects (`lib/types.ts` / `lib/api.ts`) | Person 1 plan | Proposed resolution |
| --- | --- | --- | --- | --- |
| 1 | Demo login body | `POST /api/doctors/demo-login { booking_mode }` | `{ mode }` | Backend accepts `booking_mode` (canonical) and `mode` as alias; frontend may send both during transition. |
| 2 | Dashboard | `{ doctor, date, kpis, now_serving, queue: QueueEntry[], next_token_number }`; `QueueEntry = { booking, patient, transcript_excerpt?, emergency_triggered? }` | `{ doctor, bookings, kpis }` | Backend returns the UI shape; **this is the important one** because the whole dashboard is built on it. |
| 3 | Appointments | `GET /api/doctors/{id}/appointments?date=YYYY-MM-DD` → `{ doctor, date, slots:[{time,status,patient_name,in_progress?}] }` | Not listed | Add endpoint; 30-minute slots from `open_time` to `close_time`. |
| 4 | Patient search | `{ results:[{patient,last_visit,visit_count,bookings,transcripts}] }` | `Patient[] + transcripts` | Add `bookings`, `visit_count`, `last_visit`; cap `limit=50`. |
| 5 | Check-in response | `{ user_code, patient_id, token_number: number|null, current_serving_token, estimated_wait_mins, booking:{…} }` | `{ user_code, token_number, current_serving_token, estimated_wait_mins }` | Extra fields are fine; keep `booking` for the ticket card. Decide appointment-mode token = `null` + slot. |
| 6 | Check-in status | `{ doctor, date, current_serving_token, estimated_wait_mins, is_accepting_bookings, accepting_from }` | includes `queue_length` | Extra `queue_length` is fine; UI ignores it. |
| 7 | Voice error frame | `{ type:"error", message, code? }` | `{ type:"error", detail, code }` | Client will accept `message ?? detail` in Phase 4; backend should send both or document one. |
| 8 | Voice audio frames | `audio_chunk` JSON + binary (PCM/WAV preferred); bare WAV binary is fallback | bare WAV binary | Client already plays bare WAV; for sentence streaming use `audio_chunk` + binary so PCM can be gapless. Decide and freeze. |
| 9 | Voice ticket | Client tries `POST /api/patients/{id}/voice-ticket`; 404/405/501 falls back to `WS /ws/voice?patient_id=&city=` | No ticket endpoint in plan | Either implement the short-lived ticket or accept the direct URL for the demo. Ticket is safer for a deployed link. |
| 10 | Reconnect | Client reconnects with `resume=1` after an unexpected drop | Not in plan | Backend should skip the greeting when `resume=1`; otherwise the transcript gets a duplicate greeting. |
| 11 | Times | UI tolerates `HH:MM` and `HH:MM:SS`; canonical should be `HH:MM` IST | `HH:MM` | Backend returns `HH:MM`; UI remains tolerant. |
| 12 | Health | `/api/health` with `models_ready` and/or `stt_ready`/`tts_ready`, `db_ready` | Readiness in plan | Keep both flags; UI degrades if flags are absent. |

**Contract owner:** Person 1 updates the contract; Person 2 codes to it. Any change is a message
and a docs edit — not a surprise commit in the other person's folder.

---

## 3. Supabase (P0 for production data)

Current PRD path: **Supabase Postgres** for production, local Postgres in Docker for judges.
The app uses a custom 3-field patient login and a demo doctor login — it does **not** currently
use Supabase Auth, Storage or Realtime.

### Create it

1. Sign in at <https://supabase.com> → **New project**.
2. Name: `saathi-prod` (or similar).
3. Region: **Mumbai (`ap-south-1`)** for Indian latency; pick the closest if unavailable.
4. Save the database password in a password manager. Do **not** paste it into chat.
5. Wait for the project to finish provisioning.
6. Open **SQL Editor** and run `database/init.sql` once it exists. Verify:
   ```sql
   select full_name, city, booking_mode, current_serving_token from doctors order by city;
   ```
   Expect the six seeded doctors.
7. Confirm `pgcrypto` is enabled (the init script creates it).
8. Project Settings → Database → **Connection string**:
   - **Pooler / Transaction mode**, port `6543`, host `aws-0-ap-south-1.pooler.supabase.com`.
   - Use the `postgresql+asyncpg://...` form for FastAPI.
   - Because the transaction pooler does not support prepared statements, set
     `statement_cache_size=0` in the asyncpg connect args **or** use the direct/session port
     `5432` for the app. Decide and document one.

### Values to provide (as secrets, not in chat)

- [ ] `DATABASE_URL` — full `postgresql+asyncpg://...` string.
- [ ] Project ref / region (for the runbook).
- [ ] Confirmation that `init.sql` ran and the six doctors are visible.
- [ ] Decision: Postgres-only, or also Supabase **Auth** (doctor accounts) and **Storage**
      (voice notes)? Auth/Storage would add UI + API scope; the current plan is Postgres-only.

### Optional if you choose Supabase Auth/Storage

- [ ] `SUPABASE_URL`
- [ ] `SUPABASE_ANON_KEY`
- [ ] `SUPABASE_SERVICE_ROLE_KEY` (server only; never in the browser)
- [ ] Auth redirect URL for the deployed domain
- [ ] Storage bucket name + policy

> The current app does not need the anon/service keys. If you add them, we must replace the
> custom login and add RLS policies — that is a scope decision, not a drop-in key.

---

## 4. OpenRouter / real LLM (P0 for a real agent)

The zero-key deterministic agent exists as a fallback, but Phase 4 must exercise the real LLM.

1. Create an account at <https://openrouter.ai>.
2. Add credit (USD 5–10 is enough for development; model pricing is per token).
3. Create an API key (`sk-or-v1-…`) and set a spending limit.
4. Choose a model with reliable **tool calling**:
   - `google/gemini-2.5-flash` (default in the PRD), or
   - `deepseek/deepseek-chat-v3-0324`.
5. Test the key locally:
   ```bash
   curl https://openrouter.ai/api/v1/chat/completions \
     -H "Authorization: Bearer $OPENROUTER_API_KEY" \
     -H "Content-Type: application/json" \
     -d '{"model":"google/gemini-2.5-flash","messages":[{"role":"user","content":"Namaste"}]}'
   ```
6. Provide **only** the key through the backend environment (`.env` locally, secret manager in
   deployment). Never in `NEXT_PUBLIC_*`, never in git, never in the browser bundle.

Values:
- [ ] `OPENROUTER_API_KEY`
- [ ] `OPENROUTER_MODEL` (exact model id)
- [ ] Optional `OPENROUTER_SITE_URL` / `OPENROUTER_APP_NAME` for attribution headers
- [ ] Spending limit screenshot/confirmation (no key needed in chat)

---

## 5. STT / TTS models and host hardware (P0)

### STT

- [ ] `faster-whisper` model: `small` int8 on CPU (demo baseline) or
      `large-v3-turbo` on Apple Silicon/GPU (better Hindi).
- [ ] Model weights available in `.models/` locally and baked/pre-downloaded for Docker.
- [ ] Confirm the host has enough RAM (small int8 ~1 GB; large needs more).

### TTS — pick one engine

| Choice | When | What is needed |
| --- | --- | --- |
| **Kokoro ONNX** | CPU / Docker / judge laptop | `kokoro-v1.0.int8.onnx` + `voices-v1.0.bin` (~92 MB) in `.models/kokoro/`; `espeakng-loader` + `phonemizer-fork` for Hindi. |
| **Veena** | Apple Silicon / GPU, best prosody | Veena 3B weights + SNAC codec (~several GB), PyTorch/MPS or CUDA; slower to package in Docker. |

Recommendation: **Kokoro for the judge-safe path**, Veena only if the live host is Apple
Silicon/GPU and time allows. Decide:
- [ ] `TTS_ENGINE=kokoro` or `veena`
- [ ] Voice ids (`KOKORO_VOICE_HI`, `KOKORO_VOICE_EN` or `VEENA_SPEAKER`)
- [ ] Host RAM/CPU/GPU and disk (Kokoro path: 4 GB RAM / 2 vCPU minimum, 8 GB / 4 vCPU
      recommended for latency; models + image ~2 GB).

### Other model inputs

- [ ] Hugging Face account/token **only if** a chosen model is gated or Veena requires it.
- [ ] `WHISPER_MODEL`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`.
- [ ] Confirmation that model licenses are acceptable: faster-whisper MIT, Kokoro Apache 2.0,
      Veena Apache 2.0.

---

## 6. Deployment & network (P1)

The backend must be a **long-running container with WebSocket support and model weights**.
Do not put it on a serverless-only platform (Vercel functions cannot hold `/ws/voice` or the
Whisper/Kokoro models).

- [ ] Backend host: Render/Railway/Fly.io/VPS (2–4 vCPU, 4–8 GB RAM) **or** a reliable tunnel
      (`ngrok`/Cloudflare Tunnel) for the demo. Tunnel URLs are ephemeral; for a production
      link use a real host.
- [ ] Web host: Vercel or the same Docker stack. Vercel is fine for Next.js; the API stays
      separate.
- [ ] Domain/subdomain + HTTPS. **Microphone access requires HTTPS** (or localhost).
- [ ] `NEXT_PUBLIC_API_URL` → public API origin.
- [ ] `NEXT_PUBLIC_WS_URL` → public `wss://` origin (or let it derive; use explicit for tunnels).
- [ ] `CORS_ORIGINS` includes the exact web origin.
- [ ] WebSocket upgrade works through the proxy/host.
- [ ] A phone on a different network can open the QR/check-in page and use the mic.

Values:
- [ ] Web URL
- [ ] API URL
- [ ] WS URL
- [ ] Domain/host login access **or** a tunnel process you run
- [ ] Supabase region confirmed

---

## 7. Auth, privacy & safety decisions (P0/P1)

- [ ] Doctor auth: demo login only, or real accounts? Supabase Auth would replace the
      localStorage demo session. Decide before a public link.
- [ ] `ENABLE_DEMO_LOGIN` / `DEMO_MODE` switch for the public deployment.
- [ ] Patient data policy: synthetic/demo data only for the hackathon; no real patient data.
- [ ] Transcript retention: 30 days promised in the UI; backend purge job + consent/delete
      path required for the claim to be true.
- [ ] Emergency copy approved: 108/112, never diagnose/prescribe.
- [ ] Rate limits for check-in, login and voice; lockout for demo doctor login.
- [ ] `SESSION_SECRET` generated and stored as a deployment secret.

---

## 8. Test inputs (P1)

- [ ] 10 recorded Hinglish/Hindi/English utterances + expected specialty/booking outcome
      (the demo's real accuracy claim).
- [ ] A phone and a laptop for the QR + mic test on the deployed URL.
- [ ] Judge-like hardware spec (CPU/RAM) to measure p95 TTFA; record the actual number.
- [ ] Confirm test booking data can be reset (seed script / `down -v`).
- [ ] A named demo clinic/doctor (Dr. Mahesh or Dr. Nishant) and a demo patient for the
      scripted call.

---

## 9. Secrets checklist (do not paste values in chat)

Create these in `.env`/your host's secret manager and tell me **only** that they are ready:

```env
# Backend — production
DATABASE_URL=postgresql+asyncpg://...
OPENROUTER_API_KEY=
OPENROUTER_MODEL=google/gemini-2.5-flash
SESSION_SECRET=
ENABLE_DEMO_LOGIN=true
CORS_ORIGINS=https://your-web-domain
PUBLIC_WEB_URL=https://your-web-domain
PUBLIC_WS_URL=wss://your-api-domain

# Models
TTS_ENGINE=kokoro
WHISPER_MODEL=small
WHISPER_DEVICE=cpu
WHISPER_COMPUTE_TYPE=int8
KOKORO_MODEL_PATH=.models/kokoro/kokoro-v1.0.int8.onnx
KOKORO_VOICES_PATH=.models/kokoro/voices-v1.0.bin

# Frontend (public, never secrets)
NEXT_PUBLIC_API_URL=https://your-api-domain
NEXT_PUBLIC_WS_URL=wss://your-api-domain
NEXT_PUBLIC_USE_MOCKS=false
```

- [ ] All secrets in a password manager / host secret manager.
- [ ] No key committed to git, no key in `NEXT_PUBLIC_*`, no key in the browser.
- [ ] `.env` is git-ignored; verify with `git check-ignore -v .env`.

---

## 10. Definition of done for Phase 4

Phase 4 is only complete when all of these are verified, not assumed:

1. A new patient signs up / logs in against Supabase and sees history.
2. A real Hindi/English/Hinglish voice call creates a booking in Postgres with a unique token
   or slot; the doctor dashboard and QR check-in read the same data.
3. Real STT transcribes live audio and real TTS plays chunked audio; barge-in and mute work.
4. OpenRouter tool calls create/report doctors and bookings, with the deterministic fallback
   disabled for the "real" test.
5. Emergency utterance shows the 108/112 notice and is saved as `emergency_triggered`.
6. Queue-next is atomic and moves exactly once under concurrent clicks.
7. `docker compose up --build` with no keys reaches all three routes with seeded doctors.
8. Real measurements replace the printed SLOs: TTFA p95, booking accuracy, no console errors.
9. Committed Playwright + pytest coverage for the flows above.
10. The deployed HTTPS link works on a phone, including mic and QR check-in.
11. README runbook + demo script + deck dependency/licence slide are final.

---

## 11. Fill-in hand-off form

Reply with this (or put it in a private file; don't include secrets in chat):

```text
Backend branch + latest commit:
Supabase project ready (Y/N) | region:
Supabase init.sql run + 6 doctors visible (Y/N):
DATABASE_URL stored where:
Supabase Auth/Storage needed? (Y/N, current plan = Postgres only):
OpenRouter key stored where | model id | limit:
TTS engine: kokoro / veena | voices:
Whisper model / device:
Host: web URL | api URL | ws URL | domain:
Backend host specs (CPU/RAM/GPU):
Demo login enabled on public link? (Y/N):
Test phone available? (Y/N):
10 Hindi/Hinglish test clips + expected outcome ready? (Y/N):
Retention/purge + consent approved? (Y/N):
```
