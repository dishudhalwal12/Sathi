# SAATHI PRD+TRD — Engineering Review

**File reviewed:** `SAATHI_PRD_TRD.txt` (522 lines, §1 research table + §2–§7 PRD/TRD)
**Reviewed:** 2026-11-30
**Verdict:** **6.0 / 10** — an unusually good *build spec*, a weak *engineering spec*.

---

## 1. Scorecard

| Area | Weight | Score | One-line reason |
|---|---|---|---|
| Requirements clarity & actionability | 25% | 8.5 | File tree, tokens, payloads, event order — a coding agent can start without guessing. Best part. |
| Data model correctness | 15% | 5.0 | Token allocation is racy, `current_serving_token` never resets daily, no `called_at` for the headline "Token Timer". |
| API + voice protocol | 15% | 6.0 | Event names are pinned, but no turn IDs, no partials, no barge-in, no framing rules, mic/secure-context unaddressed. |
| Security, privacy, medical safety | 10% | 3.5 | Zero authentication on patient *and* doctor APIs; the 108/112 guardrail is prompt-only (non-deterministic). |
| Feasibility & reproducibility | 15% | 4.5 | "Zero-key startup" still needs model downloads; no Dockerfiles specified; Veena on CPU in 4h is not real. |
| Product strategy & metrics | 10% | 3.0 | No problem statement, personas, competitors, success metrics, or latency SLOs. |
| Visual design system | 10% | 9.0 | Specific, opinionated, anti-slop, copy-pasteable. Genuinely strong. |
| **Weighted total** | | **6.0** | Fix the four P0 clusters below → 8.5+. |

**Blunt read:** as a hackathon prompt it's top-decile. As a document you'd hand to a real team it has demo-breaking and correctness-level defects, and it says several things that are not true (`offline` PWA, 150 ms TTS, Apache-2.0 Veena, "live" queue, "live" transcript).

---

## 2. P0 — will break the demo or the schema

### P0-1. `current_serving_token` has no date, so the queue corrupts on day 2
`doctors.current_serving_token INT` is global and permanent, but tokens restart at 1 each day. Seeded values (3, 0, 0, 0, 5, 2) are already stale rows. On day 2 every new patient is told "18 ahead of you".

**Fix** — move the counter to a per-day row, and store when the current token was called (needed by P0-4):
```sql
CREATE TABLE doctor_days (
  doctor_id             UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  service_date          DATE NOT NULL,
  current_serving_token INT  NOT NULL DEFAULT 0,
  serving_since         TIMESTAMPTZ,          -- drives the 04:12 token timer
  PRIMARY KEY (doctor_id, service_date)
);
```

### P0-2. Token allocation is a read-modify-write race
`next_token = MAX(token_number)+1` then `INSERT` is a TOCTOU. Two walk-ins scanning the QR poster together (the literal demo) get the **same token number**, and nothing in the schema rejects it.

**Fix** — three layers:
```sql
CREATE UNIQUE INDEX uq_bookings_token ON bookings(doctor_id, booking_date, token_number)
  WHERE token_number IS NOT NULL;
CREATE UNIQUE INDEX uq_bookings_slot ON bookings(doctor_id, booking_date, slot_time)
  WHERE slot_time IS NOT NULL AND status <> 'CANCELLED';
```
```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtext($1 || ':' || $2::text));  -- doctor_id, date
INSERT INTO bookings (patient_id, doctor_id, booking_date, booking_type, source,
                      token_number, symptoms_summary, checked_in_at)
VALUES ($3, $1, $2, 'TOKEN', 'OFFLINE_QR',
        (SELECT COALESCE(MAX(token_number),0)+1 FROM bookings
          WHERE doctor_id = $1 AND booking_date = $2),
        $4, now());
COMMIT;
```
Also add an idempotency guard: reject the same `(patient_id, doctor_id, booking_date)` created in the last 60 s, otherwise a double-tap on `Get Token Number` burns two tokens.

### P0-3. No authentication anywhere — on a health product
`POST /api/patients/login` takes `{full_name, phone, user_code}` and "verifies match" — i.e. possession of a name and a phone number is the whole credential. Worse, `GET /api/patients/{patient_id}/history` is unauthenticated and returns bookings **plus full call transcripts with symptoms**, and every `/api/doctors/{doctor_id}/*` mutation is a bare path parameter. Anyone who learns a UUID (they're in the QR URL, share links, and browser history) reads or edits a stranger's medical record.

**Fix (hackathon-sized):** issue a signed session on login (`itsdangerous`/JWT, 12 h), put `patient_id`/`doctor_id` in the token, never in the path or WS query string. Add a `checkin_token` (short-lived, signed, scoped to one doctor) inside the QR URL. Add a `403` path for cross-patient reads. Say explicitly that `demo-login` is a demo-only bypass behind an env flag.

### P0-4. The headline UI feature has no data model
The spec promises **"live elapsed Token Timer (`04:12`)"**, **"Estimated Wait (`15 min`)"**, and an **average wait KPI** — but `bookings` has no `called_at`, `completed_at`, or `checked_in_at`. Every one of those numbers is currently unimplementable; `avg_consult_minutes` is a static guess, not a measurement.

**Fix:**
```sql
ALTER TABLE bookings
  ADD COLUMN checked_in_at TIMESTAMPTZ,
  ADD COLUMN called_at     TIMESTAMPTZ,
  ADD COLUMN completed_at  TIMESTAMPTZ,
  ADD COLUMN cancelled_at  TIMESTAMPTZ;
```
Then: timer = `now() - called_at`; avg wait = `avg(called_at - checked_in_at)`; keep `avg_consult_minutes` only as a fallback while `COUNT(completed) < 5`.

### P0-5. Timezone: token numbers reset at the wrong hour
`booking_date DATE DEFAULT CURRENT_DATE` runs in the container's timezone, which is UTC. Between 00:00 and 05:30 IST, `CURRENT_DATE` is **yesterday** — the dashboard shows yesterday's queue and new tokens keep incrementing yesterday's sequence. `open_time`/`close_time` are naive `TIME` compared against "current IST time" that is stored nowhere.

**Fix:** pin the zone in one place and never use `CURRENT_DATE`:
```sql
booking_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date)
```
and set `TZ=Asia/Kolkata` + `PGTZ=Asia/Kolkata` in compose. All slot math in `zoneinfo.ZoneInfo("Asia/Kolkata")`.

### P0-6. Write-behind claims that the spec does not implement
Three things the document states as features are not backed by any mechanism in it:
1. **"Offline Walk-In QR Check-In PWA"** — not offline. It `POST`s for a token and polls every 10 s. No manifest, no service worker, no retry queue. Rename it, or add `manifest.ts` + SW + a queued POST.
2. **"Doctor Dashboard … live queue"** — the spec's only refresh mechanism is the *patient* polling at 10 s; the doctor dashboard has **no** polling, SSE, or WS. Hour 3 test #4 ("Doctor clicks Next Token → Walk-In screen updates live") silently relies on the patient page polling, while the doctor's own queue never refreshes when a walk-in arrives. Add `GET /api/doctors/{id}/events` (SSE) or explicit 5 s polling on the dashboard.
3. **"Live Transcript" streaming** — the client only ever sends one finished utterance blob and the server returns one final `user_transcript`; there are no partials, so the transcript cannot be live. Emit `{type:"transcript_partial", text, turn_id}` from whisper's segment generator, or rename the panel to "Conversation".

### P0-7. `docker compose up` is not actually one-command
- **`db` publishes `5432:5432`** → fails outright on any judge machine already running Postgres ("port is already allocated"). Either don't publish it, or `"5433:5432"`.
- **No named volume** for Postgres → data dies on `down`, and `init.sql` (which only runs on an *empty* volume) silently skips when a stale volume exists. Add `volumes: pgdata:` and document `docker compose down -v`.
- **No Dockerfiles** are specified at all, yet §0 rule 1 demands a clean boot. `faster-whisper` + `kokoro-onnx` need `espeak-ng`, `libgomp`, and a **model download** — so "no env, no keys, no internet" is not satisfied. Bake weights in a build stage, or ship a `models/` volume with a checksum-pinned pre-fetch script, and add an explicit degraded mode (text-only, no STT/TTS) instead of a crash.
- **`NEXT_PUBLIC_*` set under `environment:` won't work.** Next.js inlines `NEXT_PUBLIC_` vars at **build** time; a judge cannot repoint the frontend to a tunnel without a rebuild. Use a runtime `/api/config` route or `window.__CONFIG__` injected by a server component, plus the compose `build.args` you already pass.
- Add `healthcheck` for `backend` and `web`, `depends_on: condition: service_healthy`, `init: true`, and a `db` healthcheck timeout long enough for first-boot init.

---

## 3. P1 — correctness and trust

### P1-1. `UNIQUE(phone, full_name)` is the wrong identity key
Two family members on one phone can't both register with the same name; "Rahul" vs "Rahul Sharma" creates two patients with split history; and since bookings hang off `patient_id`, the doctor's "Patients & Calls" search shows the same human twice. Make `phone` the natural key (one patient per phone, `UNIQUE(phone)`), let `full_name` be updatable, and add `UNIQUE`-safe upsert on check-in. Drop `user_code` from the login credential (name+phone+code is three redundant factors and still forgeable) — it should be a display handle and a lookup hint only.

### P1-2. No unique `/queue/next` semantics, and APPOINTMENT mode is undefined
`POST /queue/next` "increments `current_serving_token` and marks previous booking COMPLETED, current IN_PROGRESS" — but the seed gives Dr. Nishant (`APPOINTMENT`) `current_serving_token = 0` and no tokens exist. What does `Call Next Token` do there? And if the next token's patient is a no-show, there is no `NO_SHOW` status and no way to skip without "completing" them. Define per mode:
- `TOKEN`: `next` → mark current `COMPLETED`, find lowest `CONFIRMED`/`IN_PROGRESS` booking for the day, set `IN_PROGRESS` + `called_at`; add explicit `POST /queue/skip`. Add `NO_SHOW` to the status CHECK.
- `APPOINTMENT`: button becomes "Start next appointment"; selects by `slot_time` within ±15 min; no token arithmetic.

### P1-3. Walk-in on an APPOINTMENT-only clinic is undefined
`POST /api/checkin/{doctor_id}` says it creates an `OFFLINE_QR` booking "with next sequential token/slot" — but the clinic's `booking_mode` is `APPOINTMENT`, so is it a token or a slot? Pick one and write it down: either `409 appointment_only` (with a "join waitlist" alternative), or an explicit overflow token that does not consume slots.

### P1-4. Deterministic zero-key fallback is 1 sentence, and it's the judge's main path
This is the path that decides the demo, and the spec gives it no states, no transition table, no lexicon, no failure behavior. Without an LLM, "मुझे दांत में दर्द है" → specialization `Dentist` requires an explicit keyword map. Specify:
```
GREET → IDENTIFY(name/city) → NEEDS(symptom keywords → specialization, city)
      → MATCH(search_doctors, ≤2) → CONFIRM(yes/no) → SLOT(chip list) → BOOK → REPEAT
```
plus: a `hi/hinglish/en` keyword lexicon for symptoms (`bukhar|बुखार|fever` → General Physician), city list, `MAX_TURNS`, `"sorry, I didn't catch that"` re-prompt ×2, and transfer to text input on 3 failures. Ship this as a table in the doc; it is ~60 lines of Python and it is the single highest-leverage paragraph missing.

### P1-5. The medical safety guardrail is a prompt, so it isn't a guardrail
"NEVER diagnose … if emergency → 108/112" depends on a stochastic model honoring instructions. Add a deterministic pre-LLM filter on the STT transcript (chest pain / seene mein dard / सीने में दर्द / saans / breathless / bleeding / khoon / behosh / unconscious) that short-circuits to the emergency script **before** any LLM or booking call, and logs the trip. Add an output-side check too. Cheap, and it's the one thing a health-track judge will probe adversarially.

### P1-6. Voice protocol has no turn correlation, no framing, no barge-in
- No `turn_id` — if a user taps Ask twice, responses interleave and the frontend can't drop the stale reply.
- Raw binary + JSON on the same socket with no opcode/header: a 5 MB mic blob is indistinguishable from an audio frame, and there's no `max_size` → trivial memory blow-up.
- `?patient_id=<uuid>` puts a patient identifier in URLs, proxy logs, and referrers (same for `/checkin/[doctorId]`).
- "Frontend skips playback if muted" — the server still *generates* audio. Send `{type:"text_input", tts:false}` or emit text first and let the client request audio, saving 300–800 ms per muted turn.
- **Echo loop:** the mic opens (`LISTENING...`) while TTS plays and the spec has no duplex rule, so Whisper will transcribe Saathi's own voice. Specify half-duplex: *stop playback + clear the audio buffer before opening the mic*; and state push-to-talk vs VAD explicitly — "interrupt" copy in §5.1 contradicts a push-to-talk binary blob protocol.

### P1-7. Hindi voice switching breaks on exactly the language you're selling
`KokoroOnnxProvider` picks `KOKORO_VOICE_HI` "when Devanagari/Hindi is detected" — but the product's differentiator is **romanized Hinglish** ("bukhar hai, doctor chahiye"), which has no Devanagari, so it silently speaks Hindi in an English voice. Use faster-whisper's `language` + `language_probability`, or force the Hindi voice for the whole session when `preferred_lang='hi-en'`.

### P1-8. Concurrency and latency budget are unaddressed
Whisper on CPU is serial. Two judges on two laptops (or one doctor + one patient) → 2× latency, and the 3rd call times out. Add an `asyncio.Semaphore(1..2)` around STT/TTS, a `429 call_in_progress`, and cache greeting audio (the same WAV is synthesized on every connect). Then state the numbers the demo will be judged on:

| Stage | Budget (Docker/CPU) | Fail action |
|---|---|---|
| End of speech → transcript | ≤ 1.2 s | show partials |
| Transcript → first token | ≤ 1.5 s | fallback state machine |
| First audio byte | ≤ 0.8 s | text-only bubble |
| End-to-end (greeting→booking card) | ≤ 12 s | — |

### P1-9. Licensing table overstates one claim, and it's the one you put in the pitch deck
`maya-research/Veena` is listed **Apache 2.0**. Verify before putting that on a slide: if the 3B backbone is Llama-derived, the weights are **Llama Community License** (not Apache 2.0, no OSI status, "Built with Llama" attribution required), and 4-bit + SNAC on CPU/MPS will not hit the stated MOS or a usable RTF in a 4-hour build. Same for **"MOS 4.2/5.0"** — no source, no eval set, no baseline. The header says "Verified Benchmarks" but §1 cites no benchmark, only a MOS number.
**Also:** the Indian voice stack decision should note DPDP Act 2023 obligations (consent before recording, purpose limitation, retention, breach notice) and add a consent checkbox + `retention_days` policy — a healthcare judge will ask.

### P1-10. `.env.example` line 241 is a corrupted connection string
```
DATABASE_URL=postgresql+asyncpg://postgres.<ref>:<password>@[aws-0-ap-south-1.pooler.supabase.com:6543/postgres](https://aws-0-ap-south-1.pooler.supabase.com:6543/postgres)
```
A coding agent will paste that Markdown link literally into `.env` and get a DNS error. Also: Supabase's **port 6543 is transaction-mode pooling**, which breaks asyncpg prepared statements — you need `?statement_cache_size=0&prepared_statement_cache_size=0`, or port 5432. And `NEXT_PUBLIC_*` does not belong in the backend `.env`.

---

## 4. P2 — polish that a judge will notice

| # | Issue | Fix |
|---|---|---|
| 1 | `#8E8B85` micro-labels on `#F7F6F3` = **3.1:1**, fails WCAG AA (4.5:1) at 11px | Use the palette's own `#6E6C68` (4.85:1), or bump to 12px/500 |
| 2 | No responsive spec for `/doctor` — a 220px sidebar + 260px rail on a phone | Define `<1024px` collapse: rail → 2-up cards, sidebar → bottom tabs |
| 3 | Accessibility absent: ripple animation, non-`<button>` orb, no `aria-live` for transcripts, no focus ring, no `prefers-reduced-motion` | One paragraph in §5.1; keyboard path is the fallback when mic permission is denied |
| 4 | "**Use Wispr Flow app for best results**" is a competitor ad + trademark inside your product, and it contradicts §0 rule 3 | "Best with headphones — speak naturally." Same UX value, no brand risk |
| 5 | `qrcode.react`, `lucide-react`, `next`, `fastapi` etc. — no pinned versions anywhere | Pin every dep; a `>=` requirements file + model download is how "works on my machine" happens at 3:50 AM |
| 6 | No `/healthz` for the compose healthcheck, no OpenAPI mention | Free demo asset: `GET /healthz` (db + model status) and point judges at `/docs` |
| 7 | Hour 3 has no buffer; Hour 2 alone (STT + 2 TTS providers + 4 tools + agent + WS) is a 6–8 h job for one person | Add a cut list per hour: *if Veena is late → kokoro only; if WS is late → POST /api/chat/text; if STT is late → text-only demo*. Declare a **feature freeze at 3:30** and a dry run at 3:40 |
| 8 | Two owners, no contract-first step, so `api.ts` and CORS will be renegotiated at hour 3 | Commit `openapi.json` at end of Hour 1 and generate the TS client from it |
| 9 | "300+ lines of original code" as compliance is trivially met and invites padding | Drop it or replace with "no generated boilerplate beyond framework scaffolds" |
| 10 | Missing as a doc: problem statement, persona, competitor set (Practo, Eka Care, Docon, Aigé), baseline metrics, GTM | One page. §1 is a vendor table, not a market case |

---

## 5. The bigger problem: this PRD contradicts the repo it was committed into

`git log` shows `f112d3d docs: add Saathi PRD + TRD` on top of a working codebase:

| | **Existing repo** | **This PRD** |
|---|---|---|
| Product | Bilingual voice **companion** (`/chat`, `/settings`) | Clinic **receptionist + queue** |
| Routes | `/`, `/chat`, `/settings`, `/offline` | `/`, `/doctor`, `/checkin/[doctorId]` |
| DB | SQLite (`sqlite+aiosqlite`), no `database/` dir | Postgres 16 + `database/init.sql` |
| Voice | `POST /api/stt`, `POST /api/tts` + `WS /ws/chat` | `WS /ws/voice` binary frames |
| Entities | sessions, chat messages | patients, doctors, bookings, call_transcripts |
| Env | `STT_MODEL`, `KOKORO_*`, `CORS_ORIGINS` | `WHISPER_MODEL`, `TTS_ENGINE`, `VEENA_SPEAKER` |
| Docker | `docker/Dockerfile.web`, `api` service on SQLite | `apps/*/Dockerfile`, `db: postgres:16` |

The PRD's §1 says "Create this **exact** directory structure" — following it means deleting `apps/web/app/chat`, `settings`, `offline`, `hooks/useRecorder.ts`, the service worker, and rewriting the backend. Two of those deleted things (SW, manifest, offline page) are what the PRD *claims* as features elsewhere.

**Decide before writing any code:** (a) `git mv` the companion into `apps/companion/` and build the clinic product alongside, reusing `useRecorder`, `useTts`, the design tokens and the PWA shell; or (b) rewrite the PRD to describe the existing product. Right now a coding agent pointed at this document will produce a third, incompatible app.

---

## 6. Ten decisions the document leaves open

1. Push-to-talk or VAD end-of-speech? (UI copy says interrupt; protocol says one blob.)
2. Postgres or SQLite? (PRD says Postgres; the running compose uses SQLite and has no `db` service.)
3. Auth model — session cookie, JWT, or signed checkin token? (Currently none.)
4. Token reset policy — midnight IST, first booking of the day, or clinic open time?
5. Walk-in on an APPOINTMENT clinic — reject, waitlist, or overflow token?
6. "Offline" PWA — real service-worker offline, or rename?
7. Veena — licensed, benchmarked, and shippable, or a slide-only "future work"?
8. Doctor identity — is `demo-login` a demo bypass or the auth model?
9. Is `booking_mode` mutable after bookings exist? (`PATCH availability` allows it — what happens to tomorrow's tokens?)
10. Transcript retention — forever, 90 days, or delete-after-visit? (DPDP.)

---

## 7. If you only fix five things

1. **Auth on every patient and doctor route** + move IDs out of URLs (P0-3).
2. **`doctor_days` + `checked_in_at/called_at`** so the token timer, avg wait, and daily reset are real (P0-1, P0-4).
3. **Advisory-lock + unique index** on token allocation (P0-2).
4. **Write the zero-key state machine** as a real transition table + Hinglish lexicon (P1-4) — it is what judges will actually use.
5. **Pin the timezone and make compose boot in one shot** (drop `5432`, add volume, runtime config, Dockerfiles, baked models) (P0-5, P0-7).

Everything else is refinement. With those five, this is an 8.5/10 document.
