# SAATHI PRD+TRD v2.0 — Engineering Review

**Reviewed:** 2026-11-30 · **Previous score:** 6.0/10 (v1) · **This version: 8.1/10**
**Verdict:** Materially better. Nearly every P0 from v1 is fixed *correctly*, not cosmetically. The remaining gaps are concentrated in three places: one dependency pin that will break `docker compose up`, a latency SLO the protocol cannot physically hit, and a semantic bug in the wait-time metric that quietly corrupts your headline KPI.

---

## 1. Scorecard

| Area | Weight | v1 | v2 | Note |
|---|---|---|---|---|
| Requirements clarity & structure | 20% | 8.5 | **9.0** | Protocol, lexicon, formulas, acceptance tests all concrete |
| Data model correctness | 15% | 5.0 | **8.0** | `doctor_days` + partial unique indexes + timestamps are the right shape |
| API + voice protocol | 15% | 6.0 | **8.0** | Turn IDs, tickets, half-duplex, barge-in — but single-WAV TTS |
| Security & medical safety | 12% | 3.5 | **7.5** | Sessions, scrypt, ws-ticket, safety filter; PIN brute-force + no consent |
| Feasibility & reproducibility | 15% | 4.5 | **8.0** | Pins verified, models baked, compose fixed — one fatal dep conflict |
| Design system | 10% | 9.0 | **9.0** | Contrast claims verified accurate; a11y motion/ARIA still absent |
| Product strategy | 8% | 3.0 | **6.5** | Problem/personas/SLOs added; no market or success metrics beyond SLOs |
| Execution plan & deliverables | 5% | 6.0 | **4.0** | **Regression** — the timebox, cut list, and demo/deck deliverables are gone |
| **Weighted** | | **6.0** | **8.1** | |

---

## 2. What I mechanically verified (and it held)

**Contrast — every claim is accurate.** I computed all 9 pairs:

| Pair | Computed | Stated | AA |
|---|---|---|---|
| `#18181B` on `#FFFFFF` | 17.72 | 17.2 | pass |
| `#52504C` on `#F7F6F3` | 7.44 | 7.5 | pass |
| `#666460` on `#F7F6F3` (11px labels) | 5.46 | 5.4 | pass |
| `#666460` on `#FFFFFF` | 5.90 | 5.9 | pass |
| `#666460` on `#F4F3EF` (KPI rail) | 5.32 | — | pass |
| `#166534` on `#ECFDF3` | 6.76 | — | pass |
| `#3F3F46` on `#F4F4F5` | 9.50 | — | pass |
| `#1E3A8A` on `#EFF6FF` | 9.52 | — | pass |
| `#991B1B` on `#FEF2F2` | 7.60 | — | pass |

v1 failed at 3.14:1; v2 passes everywhere and the printed numbers are honest rather than rounded up. Keep this discipline.

**Pins — all 18 Python and all 9 npm versions exist on their registries.** Including `next@15.1.3`, `react@19.0.0`, `@tailwindcss/postcss@4.0.0`, `kokoro-onnx@0.4.5`, `av@14.0.1`, `onnxruntime@1.20.1`. Most specs do not survive this check; this one does. `onnxruntime@1.20.1` also ships `manylinux` **aarch64** wheels for cp310–cp313, so Apple Silicon Docker works — but note there are **no cp39 wheels**, so the Dockerfile base must be `python:3.10`–`3.13` (still unspecified).

---

## 3. P0 — will break the build or a declared SLO

### P0-1. `numpy==1.26.4` + `kokoro-onnx==0.4.5` is an unsatisfiable dependency set
From PyPI metadata, `kokoro-onnx` ≥ 0.4.0 declares:

```
kokoro-onnx 0.4.5 → colorlog>=6.9.0, espeakng-loader>=0.2.4, numpy>=2.0.2,
                   onnxruntime>=1.20.1, phonemizer-fork==3.3.1
```

`requirements.txt` pins `numpy==1.26.4`. `pip install -r requirements.txt` fails to resolve:

```
ERROR: Cannot install kokoro-onnx==0.4.5 and numpy==1.26.4 because these package versions have conflicting dependencies.
```

That kills Docker build → kills acceptance test #1 → kills the entire "zero-key boot" premise, which is the one rule §0 of v1 called non-negotiable. **Fix (pick one):**

```text
numpy==2.2.1        # onnxruntime 1.19+ supports the numpy 2 C-API; ORT 1.20.1 is fine
onnxruntime==1.20.1
kokoro-onnx==0.4.5
soundfile==0.13.1   # 0.12.1 predates numpy 2; 0.13.1 is the safe pairing
```
or hold numpy at 1.26 and pin `kokoro-onnx==0.3.3` (its metadata has no numpy floor) — but 0.3.3 predates current voice handling, so verify `hf_alpha` first.

Also add `espeakng-loader` and `phonemizer-fork` explicitly (transitives today, but they are load-bearing for Hindi phonemization — if a future kokoro release drops them, Hindi silently degrades). And **test Hindi TTS in the image**, because `phonemizer-fork` + `espeakng-loader` is the whole reason the Devanagari rule works.

### P0-2. The `< 3.5s` voice SLO is unreachable as the protocol is written
The protocol streams `assistant_delta` text, then emits **one** binary WAV frame after `assistant_done`. So first-audio-byte waits for: full LLM generation → full text → entire TTS synthesis of the entire reply. For a 2–3 sentence Hindi answer on CPU, Kokoro synthesis alone is ~1.5–3s. You will measure ~5–8s on Docker, and the SLO table will be a printed lie that a judge can time with a stopwatch.

**Fix — sentence-chunked TTS streaming:**
1. On the first sentence boundary (`. ! ? ।` or `\n`), start a TTS task immediately while the LLM keeps generating.
2. Emit `{type:"audio_chunk", turn_id, seq:1, text_ref:"sentence 1", mime:"audio/wav", final:false}` + binary WAV for that sentence, then `seq:2`, etc.
3. Client enqueues audio segments and plays them gaplessly; barge-in clears the queue and drops all `seq` > current.
4. Cap each chunk at ~180 chars and pre-synthesize the greeting at startup (cache it — you currently re-synthesize the same greeting WAV on every connect).

Alternatively, keep the single-WAV design and **delete the latency SLO** — but do not ship both.

### P0-3. `checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` corrupts the wait-time metric
`checked_in_at` is set at *booking* time. For an advance appointment booked Thursday for Monday, `avg wait = called_at − checked_in_at` reports **4 days**, and "Estimated Wait = ahead × rolling_avg" inherits it. The KPI rail shows nonsense exactly on the appointment-mode demo path (Dr. Nishant).

**Fix:**
```sql
checked_in_at TIMESTAMPTZ,          -- nullable; set on arrival (walk-in POST, or a "Check in" action)
booked_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
```
and compute wait as `called_at − COALESCE(checked_in_at, booked_at)` with an outlier guard (`< 8h`), or skip bookings where `checked_in_at IS NULL` until you add the arrival step. For TOKEN clinics, set `checked_in_at = NOW()` on create (correct today) — the bug is only on future-dated appointments, which is the point: one column serving two meanings.

---

## 4. P1 — will bite in integration or judging

### P1-1. Two silent single-process assumptions
`events.py` is "in-process asyncio pub/sub", and `SESSION_SECRET` auto-generates when unset. Both are correct **only** with exactly one uvicorn worker:
- Add `--workers 4` (or run 2 replicas) and SSE on worker A never sees a booking made on worker B → "doctor queue freshness < 1s" fails intermittently.
- Every restart regenerates the secret → all cookies invalid → the judge's demo-login session dies on the container bounce after you fix a typo. With `WORKERS>1`, each worker generates a *different* secret → sessions fail randomly, which is the worst kind of bug to debug at 3 AM.

**Fix:** pin `CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--workers","1"]` and say so; and default `SESSION_SECRET` to a derived constant only in demo mode, or generate once into a mounted volume. If you want multi-worker, use Postgres `LISTEN/NOTIFY` for the event bus.

### P1-2. `phone UNIQUE` is a family-identity regression
One patient record per phone number. In Indian clinics a mother books for her child on her own phone — the child's visit and dentist appointment land in the mother's history, and the doctor opens the wrong chart. v1's `UNIQUE(phone, full_name)` had duplicates; v2 has merged humans. Pick deliberately:
- `UNIQUE(phone)` + a `patient_name` / `relation` field on `bookings` (fast, one login, correct chart per visit), **or**
- multiple profiles per phone with `UNIQUE(phone, full_name)` + a "Who is this visit for?" step in the FSM.

Either way, write the choice down — the doctor's "Patients & Calls" view depends on it.

### P1-3. 4-digit PIN, public demo emails, no lockout
`scrypt` hashing is right, but 10⁴ combinations over HTTP with no backoff is ~10 minutes of brute force against a medical dashboard, and `dr.mahesh@saathi.demo` is published in the doc. **Fix:** per-IP + per-email exponential backoff (5 failures → 60s → 300s), constant-time compare, and gate demo-login behind `ENABLE_DEMO_LOGIN` so it can be switched off in a deployed link.

### P1-4. No booking horizon, and `working_days` is never enforced
`check_availability(doctor_id, date)` — how many days out? Can a caller book Sunday at a Mon–Sat clinic? The `create_booking` tool signature in §4.1 has no `date`; `checkin.py` only ever uses `ist_today()`. So "advance appointments" is currently a same-day product. **Fix:** declare `BOOKING_HORIZON_DAYS=7`, reject non-`working_days`, add `date` to the tool schemas, and return "no slots today, try tomorrow" as an explicit FSM state rather than a dead end.

### P1-5. No degradation path when STT/TTS fails to load
The promise is "zero-key boot never fails", but model preload happens in `lifespan`. If Kokoro's ONNX load raises (arm64 wheel mismatch, truncated model, OOM in a 4 GB judge container), the app exits and `docker compose up` fails — exactly the scenario the promise exists for. **Fix:** wrap each preload in try/except, set `stt_ready` / `tts_ready`, surface them in `/health`, disable the orb (keep the text box working), and log one clear line. Add acceptance test #1b: *rename the kokoro model file → text-only booking still works*.

### P1-6. The safety filter is keyword-only, so it both misses and misfires
Good lists, but: negation ("chest pain sirf khansi hai", "seene mein dard nahi, gas hai") triggers a 108 call for a patient with reflux; variants ("dil mein dard", "sans phool rahi hai", "sir phata ja raha hai") miss. **Fix:** negation guard within a 6-token window, add the missing variants, and log every trigger for tuning. Also: `emergency_triggered` is written to `call_transcripts` but never **surfaced** to the doctor — add a red badge in "Patients & Calls", otherwise the safety work is invisible to the judge who asks about it.

### P1-7. Auth is fixed; data practice isn't (DPDP)
Transcripts carry symptoms and live forever, with no consent capture, no retention, no delete path. One paragraph + `retention_days=90` background purge + `DELETE /api/patients/me/data` is enough for credibility in a health track, and it costs ~30 lines.

### P1-8. You deleted the build plan
v1 had an hour-by-hour SOP, a cut list, and the demo-video/deck deliverables. v2 has acceptance tests but no **timebox, no feature-freeze, no cut list, no deliverable list**. For two people in a fixed window, the plan *is* a requirement. Add back:
- Timebox with freeze at T−30min, dry run at T−15min.
- Per-stage cut list: *WS slips → text path; Kokoro slips → English-only; SSE slips → 5s polling.*
- Deliverables: 3-min demo video beats, deck slide list with the dependency/licence table, README runbook.

---

## 5. P2 — small, cheap, worth doing

| # | Issue | Fix |
|---|---|---|
| 1 | Advisory lock uses undocumented `hashtext()` | `pg_advisory_xact_lock(hashtextextended(:key, 0))` (bigint) |
| 2 | Cancelled token numbers get **reused** (`MAX` filters `status<>'CANCELLED'`) — patient holding #5 can see #5 reissued | Compute `MAX(token_number)` over all statuses |
| 3 | `doctor_days.current_booking_id` has no FK → dangling pointer | Add `REFERENCES bookings(id) ON DELETE SET NULL` |
| 4 | `SAATHI-XXXX` collision unhandled → 500 on signup | Retry loop (5 attempts) on `UniqueViolationError` |
| 5 | No pagination on `/me/patients?q=` or `/me/history` | `limit`/`offset`, cap 50 |
| 6 | Tailwind v4 pinned, but tokens aren't placed anywhere | Say `@theme { --color-canvas: #F7F6F3; ... }` in `globals.css` — v4 has no JS config |
| 7 | `PUBLIC_WS_URL` default `ws://localhost:8000` breaks on LAN IP / tunnel / HTTPS | `/api/config` should derive from the request host and use `wss` when `x-forwarded-proto: https` |
| 8 | `POST /api/checkin/{doctor_id}` is public and upserts patients by phone | Rate-limit 3/min/IP; blocks queue-flooding and phone pre-binding |
| 9 | 10 turns/min is per *connection* → reconnect resets the budget | Key the limiter on patient/session |
| 10 | No `init: true`, `restart`, or memory limits; Whisper on a 4-core judge laptop | `init: true`, `mem_limit`, and a `semaphore(1)` around STT with a `429 CALL_IN_PROGRESS` |
| 11 | A11y still absent below contrast | `prefers-reduced-motion` on the ripple, `aria-live="polite"` on the transcript feed, orb as `<button>`, visible `focus-visible` ring |

---

## 6. Acceptance tests you should add

1. **IST rollover:** mock clock to `02:30 IST` (UTC previous day) → token numbers, `ist_today()`, and the dashboard date all agree.
2. **Same-phone double-tap:** two concurrent `POST /api/checkin` for one phone → exactly one patient, one booking (today's test uses *distinct* phones, which misses the realistic failure).
3. **Appointment double-book:** 5 concurrent requests for the same `slot_time` → one `201`, four `409`, no 500.
4. **Degraded boot:** hide `kokoro-v1.0.int8.onnx` → API still boots, text booking works, orb shows "Voice unavailable".
5. **Latency:** script 10 turns, log `audio_end → first_audio_byte`, assert p95 < 3.5s (or delete the SLO).
6. **FSM accuracy:** 10 recorded Hinglish clips → expected specialization/booking; that number is your demo's real accuracy claim.

---

## 7. Bottom line

**8.1/10.** This is now a document a competent engineer can implement without asking questions — which is the whole job. The credibility signal matters: your contrast numbers and version pins both survived independent verification, so the parts I *couldn't* check (the FSM lexicon, the safety regexes) get the benefit of the doubt.

Three fixes stand between this and a 9: **the numpy/kokoro conflict** (blocks the build), **sentence-chunked TTS** (blocks the SLO), and **`checked_in_at`** (blocks the KPI). After that, the highest-value remaining work is not schema — it's the execution plan you deleted, and a 3-minute demo script.
