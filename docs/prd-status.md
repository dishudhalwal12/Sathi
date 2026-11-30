# SAATHI — PRD status & phase tracking

> **Phase 4 update (2026-11-30):** the clinic backend, real LLM tool calling, real
> faster-whisper/Kokoro models and the zero-key Docker stack are now merged to `main`
> (PR #5, `8a3a30a`). See [`phase-4-verification.md`](phase-4-verification.md) for the
> evidence. The earlier "backend missing" rows below are historical; the remaining gaps are
> the landing-page hand-off, production doctor auth/rate limits, voice latency tuning and the
> spare-laptop tunnel test.

**As of:** 2026-11-30 · **Integration branch:** `main` (Phase 3 + `docs/build-plans` merged)
**Sources:** `SAATHI_PRD_TRD.txt`, `PRD_REVIEW_v2.md`, `PRD_REVIEW_v3.md`, and a direct audit
of `apps/web/`, `apps/backend/`, `docker-compose.yml` and the repo root.

## Verdict first

| Question | Answer |
| --- | --- |
| Is Person 2's UI on track? | **Yes — ahead.** Phases 1, 2 and 3 are implemented; the Phase 4 walk-in check-in page was shipped early so the doctor QR poster is not a dead link. |
| Is the full product on track for `docker compose up`? | **No, not yet — at risk.** The clinic backend, database schema and Docker stack have not landed in this repo. `apps/backend/` is still the old voice-companion service, and there is no `database/init.sql`. |
| Can we demo today? | **Yes, in mock mode** — patient voice/text booking, safety card, doctor dashboard, queue-next, transcripts, QR poster and walk-in check-in all run in-browser. |
| Can we demo live voice against the backend? | **No.** The browser transport is ready, but `/ws/voice`, the voice ticket endpoint and every clinic REST endpoint are missing. Live mode fails gracefully and tells the user to type. |

The short version: **the frontend contract is done; the critical path is now Person 1.**

> **Merge note (2026-11-30):** Vishi's `origin/docs/build-plans` was inspected and merged. It
> contained only the Person 1/Person 2 plans and `scripts/dev.ps1` — **no backend code**. The
> backend branch must still be pushed. Exact contract differences to settle are in
> [`phase-4-bucket-list.md` §2](phase-4-bucket-list.md#2-contract-reconciliation-before-integration-p0--decide-then-freeze).

---

## 1. PRD area-by-area

| PRD area | Owner | Status | Evidence / gap |
| --- | --- | --- | --- |
| §0 hackathon rules | Both | Partial | No login wall on `/` ✅; 300+ lines ✅; no third-party bloat ✅; zero-key Docker boot ❌ (compose still boots the companion API). |
| §1 monorepo layout | Both | Partial | `apps/web` + `apps/backend` exist. `database/` is missing. Web `Dockerfile` exists. |
| §2 design system | Person 2 | **Done** | Alabaster/charcoal tokens in `app/globals.css`, Inter/Newsreader/JetBrains Mono/Noto Devanagari self-hosted, hairline cards, serif KPIs, lucide at 1.6. Contrast pairs reviewed. |
| §3 database schema | Person 1 | **Missing** | No `database/init.sql`, no `patients`/`doctors`/`bookings`/`call_transcripts` schema, no seed rows. Backend uses the companion SQLite models. |
| §4.1 config | Person 1 | **Missing** | No `DATABASE_URL`, `OPENROUTER_API_KEY`, `TTS_ENGINE`, booking horizon or clinic settings in the backend. Web has `NEXT_PUBLIC_*` only. |
| §4.2 voice modules | Person 1 | **Missing** | No `voice/stt.py`, `tts.py`, `tools.py`, `agent.py` with the clinic tools. Old services exist for the companion chat. |
| §4.2 safety rules | Person 1 | **Missing (server)** | The UI has a working 108 notice + clause-scoped mock detector. The production safety filter, negation handling and trigger logging are not implemented. |
| §4.3 REST + WS API | Person 1 | **Missing** | No `/api/patients`, `/api/doctors`, `/api/bookings`, `/api/checkin`, `/ws/voice` or voice-ticket endpoint. `apps/backend/app/api/routes/` has only config/health/chat/sessions/stt/tts. |
| §5.1 patient route | Person 2 | **Done** | `/`: orb, push-to-talk/text, auth modal, transcripts, booking card, 108 notice, mute, PWA. Live transport + mock. |
| §5.2 doctor dashboard | Person 2 | **Done (mock + typed live client)** | `/doctor`: demo login/onboarding, sidebar, KPI rail, live queue + call-next + timer, appointments, patient/transcript search with emergency badge, printable QR, settings. |
| §5.3 walk-in check-in | Person 2 | **Done (mock + typed live client)** | `/checkin/[doctorId]`: form, token/slot ticket, `SAATHI-XXXX`, 10s queue polling, localStorage persistence. Shipped early from Phase 4. |
| §6 docker compose | Person 1 | **Not compliant** | Compose mounts `./.models`, uses SQLite and the companion API. No Postgres 16, no `database/init.sql`, no `web` healthcheck. |
| §7 execution plan | Both | Partial | `docs/person-2-web-phases.md` has the 4-phase plan, freeze/cut list still to be added to README. No demo video, deck or README runbook refresh for the clinic yet. |

## 2. What Person 2 has actually shipped

**Phase 1 — foundation + patient shell** (`feat/web-clinic-phase1`)
- Design system, shared UI kit, typed domain + WS contract, mock clinic, auth modal,
  transcript, booking card, text fallback, PWA icons/manifest/offline shell.

**Phase 2 — live voice I/O** (`feat/web-clinic-phase2`)
- `/ws/voice` client with tickets, JSON/binary pairing, barge-in interrupt, outbox,
  reconnect (`resume=1`), gapless PCM/WAV playback, mute, mic permission handling,
  STT/TTS readiness degradation, TTFA telemetry behind `?debug=1`.
- Exact backend contract documented in [`voice-ws-contract.md`](voice-ws-contract.md).

**Phase 3 — doctor dashboard** (`feat/web-clinic-phase3`)
- `/doctor` entry with one-click demo clinics and full clinic registration.
- Live Queue (`Call next`, timer from `called_at`, source/status/emergency badges).
- Appointments (date paging, 30-min slot grid, in-chair marker).
- Patients & Calls (name/phone/SAATHI search, visit history, transcripts, emergency badge).
- Walk-In QR (real QR to `/checkin/{id}`, printable poster).
- Clinic Settings (mode, hours, fee, average consult, working days) + availability toggle.
- 5s dashboard polling; mock clinic state persists in localStorage across reloads.
- Walk-in check-in page shipped early so QR works end-to-end in mock mode.

## 3. What is left

### P0 — blocks the live demo (Person 1)
1. `database/init.sql` with the clinic schema + six seeded doctors.
2. FastAPI clinic routers: patients, doctors, bookings, check-in, voice ticket.
3. `/ws/voice` speaking the contract in `voice-ws-contract.md`.
4. Postgres in `docker-compose.yml`, `web` + `api` healthchecks, one-worker pin.
5. Kokoro/Whisper startup with `stt_ready` / `tts_ready` in `/api/health`.
6. Safety filter with negation handling and `emergency_triggered` persistence.

### P1 — Phase 4 / integration
- Swap mock → live and run the acceptance flows against real Hindi + English audio.
- Optional SSE queue freshness (currently 5s polling; PRD target < 1s for SSE).
- Offline check-in retry queue (ticket is cached, POST is not queued).
- Committed automated tests (Playwright smoke + unit tests for formatters/safety).
- Doctor auth hardening (current demo session is localStorage only).
- `docker compose up --build` verification on a clean machine.
- 3-minute demo video, deck, README runbook, final a11y/Lighthouse pass.

### P2 — polish / known frontend gaps
- **Geolocation handshake:** PRD §5.1 asks for `getCurrentPosition` on call start. Not
  implemented; the call uses the patient's stored city. Needs a city-resolution decision
  (backend reverse geocode vs a city picker) before adding a permission prompt for nothing.
- **QR download:** the poster prints cleanly; a direct PNG/PDF download is not offered.
- **Install prompt:** installable PWA + manifest/SW work; there is no custom install card.
- **Doctor auth:** the demo session is localStorage only. PRD only requires demo login, but
  a deployed link needs real auth before it is public.
- **Check-in POST retry:** the ticket survives reload; a failed `POST` while offline is not
  queued/retried yet.
- **360px:** 390/768/1024/1440 verified; one 360px spot-check remains.
- Transcript/history pagination (UI caps at 50).
- 30-day transcript purge + consent/delete path in the backend.
- Reduced-motion pass on the new dashboard (most motion already uses CSS guards).
- Empty/error/loading states for every live endpoint (mock states are covered).

## 4. Acceptance test status

| Test | Status |
| --- | --- |
| 1. IST rollover | ❌ not implemented (backend-dependent). |
| 2. Same-phone double-tap check-in | ❌ not implemented. |
| 3. Concurrent appointment double-book | ❌ not implemented. |
| 4. Degraded boot (`tts_ready=false`) | ✅ UI handled and verified with a mocked `/api/health`; backend path absent. |
| 5. Voice latency p95 | ⚠️ client measures TTFA behind `?debug=1`; no 10-turn script yet. |
| 6. FSM accuracy on Hinglish clips | ❌ no labelled clips/tests. |
| 7. Mock end-to-end (UI) | ✅ verified with Playwright: booking, token, emergency, doctor queue, QR, check-in, reconnect, barge-in. |

## 5. On-track recommendation

The frontend was the long pole in the PRD's 4-hour SOP; it is now ahead of the backend.
To stay credible for judging:

1. **Person 1 lands the schema + REST + `/ws/voice` first** (the browser is ready).
2. Freeze UI scope after Phase 4 integration; do not add new screens.
3. Run the acceptance tests above against live data, replace mock claims with measured
   numbers, and record the 3-minute demo in the same session.

Until step 1 lands, describe the product as **"demoable frontend with a mock clinic
backend"**, not as a working zero-key full stack. That is the honest status.
