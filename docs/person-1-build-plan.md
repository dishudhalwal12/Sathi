# Person 1 — Backend, Database, Voice Pipeline & Delivery Plan

> **You are Person 1.** You own `database/`, `apps/backend/`, `docker-compose.yml`, `.env.example`,
> the voice pipeline (STT → LLM → TTS), and deployment.
> Person 2 owns `apps/web/` only — see [`person-2-build-plan.md`](./person-2-build-plan.md).
>
> Plans live on `docs/build-plans` (cut from `feat/pwa-foundation` @ `4ccdc26`).
> Source of truth: [`SAATHI_PRD_TRD.txt`](../SAATHI_PRD_TRD.txt) — §1, §3, §4, §5, §6, §7

---

## 0. TL;DR — your first 90 minutes, in order

| # | Do this | Why |
| --- | --- | --- |
| 1 | **Freeze the API contract** (§5) and send it to Person 2 | They are building against it *right now*; every hour of delay costs them a rewrite |
| 2 | Create `database/init.sql` (PRD §3, copy verbatim) + `db` service in compose | Everything else (schema, seed doctors, QR demo) depends on it |
| 3 | Add the 4 ORM models + let `init_db()` create them | Unblocks all REST work |
| 4 | Ship `patients` + `doctors` + `checkin` REST routes | The QR walk-in flow is the cheapest end-to-end demo you can give judges |
| 5 | Ship `bookings` + `queue/next` + `dashboard` | Turns the demo into a *product* (queue actually moves) |
| 6 | Then the hard part: `tools.py` → `agent.py` → `WS /ws/voice` | Do **not** start here; it is the longest pole |
| 7 | Last: bake models into the image, zero-key compose, deploy | This is the pass/fail judge criterion |

**Your one non-negotiable:** `docker compose up --build` with **no `.env` and no API keys** must
reach `http://localhost:3000` with seeded doctors, working voice, and a bookable appointment.
Everything you build should be checked against that sentence.

---

## 1. What the backend actually is today

The repo is **not** the clinic app yet. It is a bilingual voice *companion*: chat + sessions +
STT + TTS over SQLite. What you can keep is the hard, boring, already-working part — the model
plumbing.

| Module | State | Verdict |
| --- | --- | --- |
| `app/main.py` | app factory, CORS, non-blocking model warm-up, `SaathiError` handler | ✅ keep as-is |
| `app/core/config.py` | pydantic-settings, SQLite default, `asyncpg` already a dep | ✅ extend (add `TTS/STT` model paths, tool-calling knobs) |
| `app/services/db.py` | async engine, `session_scope()`, SQLite pragmas, Postgres capable | ✅ extend with domain queries |
| `app/services/stt.py` | `STTService.transcribe(audio: bytes)` → `{text, language, segments}`, Silero VAD, lazy load, 503 when missing | ✅ **reuse verbatim** |
| `app/services/tts.py` | `TTSService.synthesize(text, voice, speed)` → WAV bytes + sample rate, voice registry, engine switch | ✅ **reuse verbatim** |
| `app/services/llm.py` | OpenRouter streaming + canned fallback when no key | ⚠️ extend into a tool-calling agent |
| `app/db/models.py` | `sessions` + `messages` only | ⚠️ needs `patients/doctors/bookings/call_transcripts` |
| `app/api/routes/*` | chat, config, health, sessions, stt, tts | ❌ PRD routes don't exist |
| `database/` | **does not exist** | ❌ create it |
| `docker-compose.yml` | `api` + `web`, SQLite, **no db service** | ❌ rewrite for Postgres + baked models |
| `tests/test_api.py` | API smoke tests | ✅ extend |
| `WS /ws/voice` | only `/api/ws/chat` exists | ❌ build it |

**Gap summary:** the entire domain layer (patients, doctors, bookings, transcripts), the voice
*agent* (tools + receptionist brain), the unified voice socket, Postgres, and the zero-key
Docker guarantee. Roughly 70% of the remaining work is yours.

---

## 2. Ownership boundary

**Yours:** `database/`, `apps/backend/**`, `docker-compose.yml`, `.env.example`,
`docker/Dockerfile.*`, deployment (Supabase, tunnel), CI backend job.

**Person 2's:** `apps/web/**` — do not "helpfully" edit their components; if the contract must
change, message them and update §5 here first.

**Nobody's:** `main` is protected; work on branches, open PRs, let CI run.

---

## 3. Local environment (already set up on this machine)

Windows 11 + PowerShell. `scripts/setup.sh` / `dev.sh` are **bash-only** (`uname`, `tar`,
`.venv/bin/python`) and do not work here. What exists:

| What | Where | Status |
| --- | --- | --- |
| Python 3.12 venv + all requirements | `.venv\` | ✅ |
| Web deps | `apps/web/node_modules` | ✅ (Person 2's, installed already) |
| Backend env | `.env` (SQLite default) | ✅ |
| `.models\` weights | — | ⏳ **empty** — voice is silent until you fix this (§9) |
| Docker Desktop | `C:\Program Files\Docker\...` | ✅ installed — check it's running (`docker info`) |
| API smoke test | — | ✅ `/api/health` → `{"status":"ok","models_ready":{"stt":false,"tts":false}}` |

```powershell
# run API + web together (binds 0.0.0.0 so a phone can reach it)
.\scripts\dev.ps1

# or backend alone
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --app-dir apps\backend --port 8000

# gates before you push
.\.venv\Scripts\ruff.exe check app --config apps\backend\pyproject.toml
cd apps\backend; ..\..\.venv\Scripts\python.exe -m pytest -q
```

**CI caveat:** `.github/workflows/ci.yml` only runs on `main` and on PRs **into `main`**. Pushes
to `feat/pwa-foundation` or your branch get no checks — so run the gates locally.

---

## 4. Branch & PR workflow

```powershell
git switch -c feat/backend-clinic-api      # from docs/build-plans or feat/pwa-foundation
git rebase origin/feat/pwa-foundation      # daily
git commit -m "feat(api): add patients and doctors routers"
git push -u origin feat/backend-clinic-api
```

Conventional Commits, scopes: `api`, `db`, `voice`, `stt`, `tts`, `agent`, `docker`, `deploy`.
One PR per epic. **Commit `database/init.sql` first** — it is the file Person 2 will seed their
mocks from and the one thing judges can read to understand your data model.

---

## 5. Contract freeze — publish this in the first hour

Person 2 is coding against this *today*. Copy this section into the PR description and message
them the diff whenever it changes. **Shape rules:**

- IDs are UUID **strings** in JSON.
- Dates `YYYY-MM-DD`, times `HH:MM` (IST, no offsets in the wire format).
- Timestamps (`created_at`) are full ISO-8601 **with** `+05:30`.
- Errors: `{"detail": "<human message>", "code": "<MACHINE_CODE>"}` with a sane status code.
  Your `SaathiError` handler already does exactly this — keep using it.
- Never send `None` for a field the UI displays; send `[]` / omit the key.

```ts
Patient  { id, user_code, full_name, phone }
Doctor   { id, full_name, clinic_name, specialization, city, address, consultation_fee,
           booking_mode: "TOKEN" | "APPOINTMENT", open_time, close_time,
           avg_consult_minutes, is_accepting_bookings, current_serving_token }
Booking  { id, doctor_id, booking_date, booking_type, source, token_number, slot_time,
           symptoms_summary, status, patient? }
CheckinStatus { doctor, current_serving_token, estimated_wait_mins, queue_length,
                is_accepting_bookings }
```

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/api/patients/signup` | `{full_name, phone}` → patient + `user_code` (`SAATHI-XXXX`) |
| `POST` | `/api/patients/login` | `{full_name, phone, user_code}` → patient + recent bookings |
| `GET` | `/api/patients/{id}/history` | bookings + transcripts |
| `POST` | `/api/doctors/onboard` | by `email`; returns existing on conflict |
| `POST` | `/api/doctors/demo-login` | `{mode: "TOKEN"\|"APPOINTMENT"}` → Dr. Mahesh / Dr. Nishant |
| `GET` | `/api/doctors/{id}/dashboard` | today's bookings + KPIs + serving token |
| `PATCH` | `/api/doctors/{id}/availability` | toggle + hours + booking mode |
| `POST` | `/api/doctors/{id}/queue/next` | marks current `COMPLETED`, returns next |
| `GET` | `/api/doctors/{id}/patients?q=` | search + transcripts |
| `GET` | `/api/checkin/{id}/status` | **public**, polled every 10s by the QR screen |
| `POST` | `/api/checkin/{id}` | `{full_name, phone, symptoms_summary?}` → token |
| `WS` | `/ws/voice?patient_id=&city=` | the voice agent (see below) |

**WS frame sequence** — Person 2's client is written against this exactly:

```jsonc
// on connect (server pushes, in this order)
{ "type": "status", "state": "idle" }
{ "type": "assistant_message", "text": "Namaste! Main Saathi hoon...", "lang": "hi-en" }
<binary WAV, 24 kHz mono 16-bit>          // greeting audio

// client → server
<binary audio>                             // ONE recorded utterance (webm/opus or wav)
{ "type": "text_input", "text": "..." }

// server → client, per turn
{ "type": "status", "state": "transcribing" }
{ "type": "user_transcript", "text": "...", "lang": "hi" }
{ "type": "status", "state": "thinking" }
{ "type": "booking_confirmed", "booking": { ... } }   // only when a booking was created
{ "type": "assistant_message", "text": "...", "lang": "hi-en" }
{ "type": "status", "state": "speaking" }
<binary WAV>                               // one or more chunks; client queues them
{ "type": "status", "state": "idle" }
{ "type": "error", "detail": "...", "code": "STT_FAILED" }   // on failure, then idle
```

Put this in `apps/backend/app/api/routes/voice.py` as a docstring **and** in your PR — it is the
single most expensive thing to get out of sync.

---

## 6. Database — `database/init.sql` is yours and it is judged

PRD §3 has the complete schema + 6 seeded doctors. Copy it verbatim, then make it work in both
worlds:

| Concern | Postgres (compose + Supabase) | SQLite (fast local dev) |
| --- | --- | --- |
| Schema source | `database/init.sql` run by the `db` container at first boot | `Base.metadata.create_all()` in `init_db()` |
| UUID PKs | `gen_random_uuid()` + `pgcrypto` | app-side `uuid4()` in the ORM default |
| Arrays (`working_days TEXT[]`) | native | `JSON` column + python `list` |
| Concurrency | real, needs locking (§7 P1-T2.3) | single writer, serialised |
| Timestamps | `TIMESTAMPTZ` | `DateTime(timezone=True)` (stored naive-ish — always write UTC) |

Two sources of truth is a trap: keep `init.sql` **and** the ORM models in the same PR, and add a
test that inserts one row of each table through the ORM. If they drift, the demo fails on
Person 2's machine but not yours.

**Seed data is a product feature.** The 6 doctors (Jaipur + Delhi, TOKEN and APPOINTMENT modes,
real addresses and fees) are what judges see in the first 5 seconds. Verify with:

```sql
SELECT full_name, city, booking_mode, current_serving_token FROM doctors ORDER BY city;
```

### Tasks

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| P1-T1.1 | `database/init.sql`: 4 tables, indexes, `pgcrypto`, 6 seed doctors, idempotent (`IF NOT EXISTS` / `ON CONFLICT DO NOTHING`) | `database/init.sql` | Runs twice with no error; `\dt` shows 4 tables |
| P1-T1.2 | ORM models: `Patient`, `Doctor`, `Booking`, `CallTranscript` matching the SQL 1:1 | `app/db/models.py` | Round-trip insert/select test passes on SQLite |
| P1-T1.3 | `init_db()` gains `create_all` for SQLite; Postgres skips it and relies on `init.sql` | `app/services/db.py` | Fresh SQLite file boots; Postgres boots without `create_all` |
| P1-T1.4 | DB health in `/api/health`: `db_ready`, row counts | `app/api/routes/health.py` | Health tells you *which* store is live |
| P1-T1.5 | `SAATHI-XXXX` code generator (unique, retry on conflict) | `app/services/db.py` or `app/core/ids.py` | 10k generates, no collision, no crash |

---

## 7. Epics & tasks

`⛔` = blocked on the contract decision; everything else is independent.

### E0 — Foundation (60–90 min)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| P1-E0.1 | Extend `core/config.py`: `API_PREFIX`, `VOICE_ENABLED`, tool-calling limits, `DEMO_MODE`, IST tz constant | `app/core/config.py` | Every knob in `.env.example`, all optional |
| P1-E0.2 | Domain schemas (pydantic v2): request/response DTOs per §5 | `app/schemas/{patient,doctor,booking,checkin}.py` | OpenAPI at `/docs` shows the contract exactly |
| P1-E0.3 | Thin routers mounted in `api/router.py` returning **stubbed but correctly shaped** responses | `app/api/routes/{patients,doctors,bookings,checkin}.py` | Person 2 can integrate against real URLs on day 1 |
| P1-E0.4 | `app/core/time.py`: `now_ist()`, `to_ist(date, time)`, slot generation | `app/core/time.py` | Slot math tested (open 10:00–19:00, 30 min → 18 slots) |

> E0.3 is the highest-leverage hour of your day: real endpoints with fake bodies unblock the
> frontend without you having written a single query.

### E1 — Patients & Auth-lite (~1h)

| ID | Task | Done when |
| --- | --- | --- |
| P1-E1.1 | `signup`: upsert on `(full_name, phone)`, generate `SAATHI-XXXX`, return existing if present | Calling twice returns the same `user_code`, no 500 |
| P1-E1.2 | `login`: verify the 3-field match; wrong code → `401 {"code":"PATIENT_NOT_FOUND"}` | Wrong combos never leak "phone exists" |
| P1-E1.3 | `history`: bookings + transcripts, newest first | Empty patient returns `[]`, not 404 |

No passwords, no JWT — the PRD does not have them. Add a one-line comment saying so, so a
reviewer knows it is deliberate and not an oversight.

### E2 — Doctors, queue & check-in (the demo spine, ~2.5h)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| P1-T2.1 | `onboard` (by email, returns existing), `demo-login` (the two seed doctors) | `routes/doctors.py` | One-click demo login returns Dr. Mahesh (TOKEN) and Dr. Nishant (APPOINTMENT) |
| P1-T2.2 | `dashboard`: today's bookings (online + QR), KPIs, `current_serving_token`, queue length | `routes/doctors.py` | Numbers agree with `SELECT count(*)` by hand |
| P1-T2.3 | **Token allocation that cannot duplicate** — see below | `services/bookings.py` | 20 concurrent bookings → tokens 1..20, no dupes, no gaps |
| P1-T2.4 | `queue/next`: current → `COMPLETED`, next → `IN_PROGRESS`, `current_serving_token += 1`, all in one transaction | same | Two clicks in two tabs move the queue exactly once each |
| P1-T2.5 | `availability` PATCH: toggle, hours, booking mode | same | Toggle OFF → `checkin` refuses with a clear message |
| P1-T2.6 | `patients?q=`: name/phone/`SAATHI-XXXX` search + transcripts | same | Search by partial phone works |
| P1-T2.7 | `POST /api/checkin/{id}`: upsert patient, create `OFFLINE_QR` booking, return token + wait estimate | `routes/checkin.py` | New phone number → new `SAATHI-XXXX`; repeat → same patient |
| P1-T2.8 | `GET /api/checkin/{id}/status`: public, cheap, no auth | same | Polled 6×/min/screen without hurting anything |

**Token allocation (T2.3) — do not hand-wave this.** Two walk-ins at the same second must get
different tokens. Postgres:

```sql
-- inside one transaction, per (doctor_id, booking_date)
SELECT pg_advisory_xact_lock(hashtext(:doctor_id || ':' || :booking_date));
INSERT INTO bookings (..., token_number)
SELECT ..., COALESCE(MAX(token_number), 0) + 1
  FROM bookings WHERE doctor_id = :doctor_id AND booking_date = :booking_date;
```

…plus `UNIQUE (doctor_id, booking_date, token_number)` in `init.sql` and a retry-on-conflict
loop (3 attempts) so the race becomes a duplicate-key error you absorb, not a corrupted queue.
SQLite: wrap in `BEGIN IMMEDIATE` and let its single-writer lock serialise.

**Wait estimate:** `max(next_token - current_serving_token, 0) * avg_consult_minutes` — and clamp
it to `[0, 240]` so a stale `current_serving_token` doesn't print "540 min".

### E3 — Voice pipeline (the long pole, ~4h)

Order matters: **tools → agent (text-only) → socket → audio.** Never debug audio and SQL at the
same time.

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| P1-T3.1 | `tools.py`: 4 scoped tools, `patient_id` injected from the session, **never** from LLM args | `app/services/tools.py` | A malicious `{"patient_id": "other"}` arg is ignored |
| P1-T3.2 | `agent.py` text-only loop: OpenRouter + `tools=[...]`, max 4 hops, streaming text out | `app/services/agent.py` | "Dentist in Jaipur kal" → `search_doctors` → 2 options spoken |
| P1-T3.3 | **Deterministic zero-key state machine** (no LLM): greet → match city/specialty → offer → confirm → book | `app/services/agent.py` | With no key, a full Hindi booking completes |
| P1-T3.4 | Emergency guardrail: keyword pre-check (chest pain, saans, khoon, behosh) *before* the LLM, replies "108 / 112" | `app/services/agent.py` | Works even with the LLM down or a garbage model reply |
| P1-T3.5 | `WS /ws/voice`: accept, bind session, greeting (text + WAV), then the frame sequence in §5 | `app/api/routes/voice.py` | `wscat`/browser gets greeting audio before speaking |
| P1-T3.6 | Audio decode: browser webm/opus → PCM 16 kHz in memory via `av` (already a dep); reject >30 s / >10 MB | `app/services/stt.py` (extend) | Hindi sentence → correct transcript |
| P1-T3.7 | **Sentence-chunked TTS**: speak sentence 1 while the LLM writes sentence 2 | `routes/voice.py` | First audio in < 2.5 s on CPU |
| P1-T3.8 | Persist `call_transcripts` on disconnect (messages JSONB, summary) | `services/db.py` | Doctor dashboard shows the transcript after a call |
| P1-T3.9 | Graceful degrade: no models → `error` frame `{code:"MODELS_UNAVAILABLE"}` + text still works | `routes/voice.py` | Socket never dies silently |

**Prompt guardrails** (in `app/prompts/system.py`): warm Indian receptionist, mirror the
patient's language (Hindi / English / Hinglish), **max 2–3 short sentences** per turn (TTS
latency), never diagnose or prescribe, escalate emergencies to 108/112, and always read back the
token number *and* the clinic address.

**Latency budget on CPU** (what to measure, in this order): STT small int8 ~0.8–1.5 s · LLM first
token ~0.6–1.5 s · TTS ~150 ms/sentence. If the demo feels slow, it is almost always TTS waiting
for the *whole* reply — fix it with T3.7, not by buying a GPU.

### E4 — Zero-key compliance & Docker (~1.5h) — this is the pass/fail item

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| P1-T4.1 | `db` service (postgres:16-alpine + `init.sql` mount + healthcheck) | `docker-compose.yml` | `db` becomes healthy before `api` starts |
| P1-T4.2 | Bake models into the API image: Whisper `small` int8 + Kokoro int8 (~350 MB) at build | `apps/backend/Dockerfile` | Image boots **offline** with `models_ready: {stt:true,tts:true}` |
| P1-T4.3 | Compose runs with zero env: no `OPENROUTER_API_KEY` → deterministic agent still books | `docker-compose.yml` | `docker compose up --build` on a clean machine reaches a booking |
| P1-T4.4 | Health/readiness: `api` healthy only when DB + models are ready; `web` depends on it | compose | No race where web renders before the API exists |
| P1-T4.5 | Image size sanity: report final size; keep < 1.5 GB | Dockerfile | Documented in the PR |
| P1-T4.6 | `docker compose down --rmi all -v` leaves nothing behind | — | Clean re-run reproduces T4.3 |

> Current `docker-compose.yml` mounts `./.models` **read-only** and has no `db` service. On a
> judge's machine there is no `./.models`, so today the container starts *silent* — that is the
> bug T4.2 exists to fix.

### E5 — Deploy & demo link (~1h)

| ID | Task | Done when |
| --- | --- | --- |
| P1-T5.1 | Supabase Cloud Postgres: run `init.sql`, set `DATABASE_URL` | `psql` shows 6 doctors |
| P1-T5.2 | **pgbouncer gotcha**: Supabase pooler (port 6543) breaks prepared statements → `connect_args={"statement_cache_size": 0}` (or use port 5432 direct) | No `DuplicatePreparedStatement` errors |
| P1-T5.3 | Tunnel (`ngrok http 8000`) + set `CORS_ORIGINS` to the public web origin | Live URL books from a phone |
| P1-T5.4 | `OPENROUTER_API_KEY` set on the hosted env only; never in git, never in the image | Key absent from repo + image history |
| P1-T5.5 | `TTS_ENGINE=veena` only if the host is Apple Silicon; otherwise stay `kokoro` | Documented in `.env.example` |

### E6 — Tests & CI (~45 min, spread out)

| ID | Task | Done when |
| --- | --- | --- |
| P1-T6.1 | pytest: signup idempotency, token sequence under concurrency, queue/next transitions, checkin status shape | 100% pass on SQLite |
| P1-T6.2 | pytest: WS handshake with models absent → greeting frame + `MODELS_UNAVAILABLE` on audio | No hang, no 500 |
| P1-T6.3 | pytest: zero-key agent books an appointment (deterministic path) | The judge scenario is a test |
| P1-T6.4 | `ruff check app` clean; `compileall` clean | CI backend job green |
| P1-T6.5 | Extend CI to run on `feat/pwa-foundation` too (or at least on PRs into it) | Your partner gets checks |

### E7 — Submission (~45 min)

| ID | Task |
| --- | --- |
| P1-T7.1 | Final `docker compose up --build` from a **fresh clone** (no `.env`, no `.models`) |
| P1-T7.2 | Record your video segments: Hindi voice call → booking card → dashboard queue → QR token |
| P1-T7.3 | Deck slide: "third-party deps" — faster-whisper (MIT), kokoro-onnx (Apache 2.0), Postgres; OpenRouter **optional** |
| P1-T7.4 | README quickstart verified by someone who has never run it |

---

## 8. Delivery order if you only get one day

1. **Contract freeze** (§5) → 30 min, unblocks Person 2.
2. `database/init.sql` + models → 60 min.
3. `patients` + `checkin` (public!) → 60 min. *This alone is a shippable demo.*
4. `doctors` dashboard + `queue/next` → 60 min.
5. Zero-key compose with baked models → 60 min. *(Do it early: it is the judge criterion and it
   catches packaging bugs that only appear in a container.)*
6. `tools` + `agent` (deterministic first, LLM second) → 90 min.
7. `WS /ws/voice` + chunked TTS → 90 min.
8. Deploy + demo → 45 min.

Cut from the bottom: Veena, transcripts UI plumbing, patient history, search. Never cut: seed
data, zero-key boot, token uniqueness, the 108/112 guardrail.

---

## 9. Risks — the ones that actually bite

| Risk | Symptom | Mitigation |
| --- | --- | --- |
| **No models on the judge's machine** | Beautiful UI, total silence | Bake into the image (T4.2); `models_ready` in health; verify offline |
| Model download at first request | 60 s stall mid-demo | Pre-download at build; warm-up in lifespan (already there) |
| Duplicate token numbers | Two patients, one `#07` | Advisory lock + unique index + retry (T2.3) |
| LLM returns prose instead of a tool call | Booking never happens | Strict `tools=[...]` schema, `tool_choice="auto"`, validate + one retry, then deterministic path |
| Hinglish misdetected as English | Robotic Hindi reply | Let Whisper autodetect; pass detected `lang` to TTS voice selection; never force a language |
| WebM/Opus decode failure | 500 on first utterance | Decode via `av` in memory, reject with a clear `error` frame, accept WAV too |
| TTS blocks the whole reply | 6–9 s silence before speaking | Sentence-chunked TTS (T3.7) |
| Supabase pooler + asyncpg | `DuplicatePreparedStatement` | `statement_cache_size=0` (T5.2) |
| Two sources of truth (SQL vs ORM) | Works locally, dies in Docker | Same-PR rule + round-trip test (T1.2) |
| `init.sql` only runs on an empty volume | Schema changes silently ignored | `docker compose down -v` in your loop; note it in README |
| Person 2 builds against a stale shape | Rework on integration day | §5 is a living contract; message every change |

---

## 10. What you owe Person 2 (and when)

| When | Owe them |
| --- | --- |
| Hour 0 | §5 contract + confirmation of the 5 answers below |
| Hour 1 | Real URLs returning correctly-shaped stub JSON (E0.3) |
| Hour 2 | `/api/checkin/{id}/status` + `POST /api/checkin/{id}` (their whole route 3) |
| Hour 3 | `demo-login` + `dashboard` (their whole route 2) |
| Hour 4 | `WS /ws/voice` on a stable URL, or an explicit "not today, use text_input" |

**Answers to their open questions (decide these now, in writing):**

1. **Migration path:** rewrite `apps/web` in place to the 3 clinic routes — one app, one deploy.
   Do not start a second app.
2. **API availability:** stubs by hour 1, real by hour 3, voice socket hour 4.
3. **Database:** Postgres **in compose** (it is the PRD's judge path) with SQLite allowed for
   fast local dev. `init.sql` is the single schema source.
4. **Ports:** web dev on **3000**, API on **8000**. Change `NEXT_PUBLIC_APP_URL` to match.
5. **Old routes:** `/chat` and `/settings` may be retired once `/`, `/doctor`, `/checkin` exist.
   Keep them until then so nothing 404s mid-demo.

---

## Appendix — commands you will actually use

```powershell
# dev
.\scripts\dev.ps1

# backend gates (mirror CI)
.\.venv\Scripts\ruff.exe check apps\backend\app
.\.venv\Scripts\python.exe -m compileall -q apps\backend\app
Set-Location apps\backend; ..\..\.venv\Scripts\python.exe -m pytest -q

# DB poking (SQLite)
.\.venv\Scripts\python.exe -c "import sqlite3;c=sqlite3.connect('data/saathi.db');print(c.execute('select name from sqlite_master where type=\"table\"').fetchall())"

# Postgres in compose
docker compose up -d db
docker compose exec db psql -U saathi -d saathi -c "SELECT full_name, city, booking_mode FROM doctors;"

# full judge run
docker compose down -v --rmi all
docker compose up --build          # expect http://localhost:3000

# Supabase
$env:DATABASE_URL = "postgresql+asyncpg://postgres.<ref>:<pwd>@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres"

# tunnel
ngrok http 8000
```

**Target tree you are creating**

```text
database/
└── init.sql                      # 4 tables + 6 seed doctors (PRD §3)
apps/backend/app/
├── api/routes/{patients,doctors,bookings,checkin,voice}.py
├── core/{config.py,time.py}
├── db/models.py                  # + Patient, Doctor, Booking, CallTranscript
├── schemas/{patient,doctor,booking,checkin}.py
└── services/{bookings.py,tools.py,agent.py}   # + extended stt.py, tts.py, db.py
docker-compose.yml                # db + api + web, zero-key boot
```
