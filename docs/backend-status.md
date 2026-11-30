# Backend status — Person 1 → Person 2 hand-off

**As of:** 2026-11-30 · **Branch:** `feat/backend-clinic-api` · **Database:** Supabase Postgres 17 (ap-southeast-2), live and seeded.

The backend is now **real**, not a stub. Every route the web app calls except the LLM
tool-calling upgrade exists and returns the shapes in `apps/web/lib/types.ts`.

---

## ✅ Done and verified

| Area | What exists | Evidence |
| --- | --- | --- |
| **Schema** | `database/init.sql` — patients, doctors, bookings, call_transcripts, indexes, token + slot uniqueness, RLS on | applied to Supabase; 4 tables present |
| **Seed** | `database/seed_demo.sql` — 6 clinics, 5 patients, today's queue, 2 transcripts, re-runnable | 6 / 5 / 9 / 2 rows, Mahesh serving `#3` |
| **Patients** | `POST /api/patients/signup` (idempotent, `SAATHI-XXXX`), `login` (3-field, vague failure), `GET /{id}/history` | 50 tests |
| **Walk-in** | `GET /api/checkin/{id}/status`, `POST /api/checkin/{id}` — token or next free slot, 409 when paused/full | token 6 issued on a seeded queue |
| **Doctors** | `demo-login` (`booking_mode` or `mode`), `onboard`, `dashboard`, `appointments?date=`, `patients?q=`, `availability`, `queue/next` | dashboard = 5 visits, 3 in queue, serving #3, next #6 |
| **Voice** | `POST /api/patients/{id}/voice-ticket`, `WS /ws/voice` with the documented frames, `resume=1`, transcript persistence | ticket round-trip tested; frames smoke-run |
| **Agent** | Deterministic Hinglish receptionist — books with **no API key**, no network, no models | booking flow covered by tests |
| **Safety** | Pre-LLM emergency detection with negation handling → always answers 108/112, sets `emergency_triggered` | unit-tested |
| **Health** | `stt_ready`, `tts_ready`, `db_ready`, `database{backend, clinic_ready, missing_tables}` | `clinic_ready: true` against Supabase |

**Verification:** 50 tests pass, `ruff check` clean, and the API was booted against the live
Supabase project: `db=postgresql clinic_ready=True`, dashboard `visits=5 queue=3 now_serving=3 next=6`.

---

## ⏳ Remaining (in priority order)

| # | Item | Why it matters | Notes |
| --- | --- | --- | --- |
| 1 | **`docker compose up` with `db`** | The PRD's judge criterion: no keys, one command, seeded doctors | Needs a `db` service on `database/init.sql`, `api` healthcheck, one worker |
| 2 | **Models baked into the API image** | Otherwise a judge's machine boots the app **silent** (no Whisper/Kokoro weights) | ~350 MB: Whisper small int8 + Kokoro int8 at build time |
| 3 | **LLM tool-calling path** | Nicer conversations than the deterministic agent | `OPENROUTER_API_KEY` unset for now; the fallback is the demo path |
| 4 | **WS automated test** | Starlette's TestClient deadlocks on websocket teardown | Covered by a live smoke run instead; CI stays green |
| 5 | **Transcript purge job** | The UI promises 30-day retention (`expires_at` is set) | Simple `DELETE … WHERE expires_at < now()` |

---

## How to run it (already configured)

```powershell
# repo root — .env already points at Supabase
.\scripts\dev.ps1

# API  : http://localhost:8000/docs
# Web  : http://localhost:3000   (apps/web/.env.local has NEXT_PUBLIC_USE_MOCKS=false)
```

Check `GET /api/health` first: `database.clinic_ready` must be `true`.

**Demo IDs you can use right now**

| What | Value |
| --- | --- |
| Token clinic (queue at #3) | `11111111-1111-1111-1111-111111111101` — Dr. Mahesh Sharma |
| Appointment clinic (10:00 taken) | `11111111-1111-1111-1111-111111111102` — Dr. Nishant Kothari |
| Returning patient | `Aarav Gupta` / `9829012345` / `SAATHI-9001` |
| Emergency transcript | patient `SAATHI-9002`, `emergency_triggered = true` |

---

## For Person 2 — what to check

1. Run `.\scripts\dev.ps1`, open `http://localhost:3000` — the patient route should now be **live**
   (not mock): signup → orb → text input → booking card.
2. `/doctor` → one-click demo login → dashboard shows the seeded queue (5 visits, serving #3).
   `Call next` should advance to #4 and refresh KPIs.
3. `/checkin/11111111-1111-1111-1111-111111111101` → submit a name/phone → token **#6**.
4. Report any shape mismatch against `lib/types.ts` — the backend now follows that file, so a
   mismatch is a bug on my side, not a contract negotiation.
