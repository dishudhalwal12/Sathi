# Person 2 — Unified Web App Build Plan

**Owner:** Person 2 (frontend UI/UX)
**Scope:** `apps/web/` — the patient voice PWA (`/`), doctor dashboard (`/doctor`), and
walk-in QR check-in (`/checkin/[doctorId]`).
**Source of truth:** `SAATHI_PRD_TRD.txt` §1, §2, §5 + the accepted review changes in
`PRD_REVIEW_v2.md` / `PRD_REVIEW_v3.md`.
**Branch:** `feat/web-clinic-phase3` (stacked on `feat/web-clinic-phase2`; one commit
per phase, merged after the phase exit criteria below pass).

The build is split into four phases. Every phase leaves `main` buildable and every phase
has a demo path, so a slipped phase degrades scope instead of breaking the app.

---

## 0. Contract with Person 1

The UI never invents a response shape. Everything the app renders comes from
`apps/web/lib/types.ts`, which mirrors the REST/WS contract in the PRD.

| Area | Person 2 sends | Person 1 returns |
| --- | --- | --- |
| Patient signup/login | `{ full_name, phone }` / `{ full_name, phone, user_code }` | `Patient` + recent bookings |
| Voice call | ticket + `WS /ws/voice` (see [`voice-ws-contract.md`](voice-ws-contract.md)) | status, transcripts, `assistant_message`, `audio_chunk` + binary, `audio_end`, `booking_confirmed`, `emergency`, `error` |
| Doctor dashboard | demo-login / dashboard / queue-next / availability | `DoctorDashboard` |
| Walk-in | `POST /api/checkin/{doctor_id}` | `CheckinTicket` |

Phase 1 runs entirely on the mock adapter (`lib/data.ts` + `lib/mock/`) so Person 2 is not
blocked by the backend. Flipping `NEXT_PUBLIC_USE_MOCKS=false` switches every call to the
real FastAPI client in the same file — no component changes.

**Non-negotiable UI rules (from the PRD):**
- `/` opens on the voice interface. No login wall; auth is a modal triggered on first use.
- Warm alabaster palette, no orange, no gradients, no emoji in UI copy, lucide icons at
  `strokeWidth={1.6}`, hairline borders over shadows.
- 11px uppercase mono micro-labels, Inter for UI, Newsreader for large KPIs.
- `prefers-reduced-motion` respected, visible focus ring, transcript is `aria-live`.

---

## 1. Phase 1 — Foundation + Patient Voice Shell

**Goal:** a demoable patient screen with the design system, typed contract, mock backend,
auth, and a scripted receptionist conversation. No microphone or real WebSocket yet.

Deliverables:
- [x] Design tokens moved into Tailwind v4 `@theme` (`canvas`, `paper`, `surface`, `pill`,
      `line`, `ink`, status tones) + self-hosted Inter / Newsreader / JetBrains Mono /
      Noto Devanagari (`public/fonts`, no build-time Google Fonts fetch).
- [x] Shared kit: Button, Card, Pill, Field, Modal, SegmentedControl, Spinner, micro-label.
- [x] `lib/types.ts` — the full clinic domain + WS frame union.
- [x] `lib/api.ts` — typed REST client, host-derived API/WS URLs, timeouts, `ApiError`.
- [x] `lib/mock/` + `lib/data.ts` — six seeded doctors, demo patient, walk-in fixtures,
      and a deterministic Hinglish receptionist (symptom → doctor → confirm → booking).
- [x] Patient route `/`: header, 180px voice orb, status micro-copy, collapsible live
      transcript, booking confirmation card, bottom text bar, mute toggle, patient pill.
- [x] Auth modal: Returning / New patient, validation, generated `SAATHI-XXXX`, consent line,
      demo-patient shortcut, switch/sign-out.
- [x] PWA metadata, icons and offline shell re-skinned to the new palette.

Exit criteria:
- `npm run typecheck` and `npm run build` pass with no warnings from our code.
- A judge can open `/`, create an ID (or use the demo patient), type
  "Dentist ke liye appointment chahiye" → see the transcript, doctor offer, confirmation,
  and booking card — with no backend running.
- 390px and 1440px widths both render without horizontal scroll; keyboard-only auth works.

Deferred to Phase 2: microphone capture, real WS transport, chunked audio playback,
barge-in, reconnect/degraded-voice states.

---

## 2. Phase 2 — Voice I/O + Realtime Transport

**Goal:** replace the mock transport with the real call loop.

Deliverables:
- [x] `lib/voice/websocket.ts` implementing the `VoiceTransport` interface: ticket →
      socket, JSON + binary frame pairing, `interrupt`, outbox during connect/reconnect,
      and five fast reconnect attempts (~5 s) with `resume=1`.
- [x] Push-to-talk on top of the existing `MediaRecorder` (WebM/Opus, 64 kbps, VU level,
      echo cancellation, permission-denied path); mic errors are shown inline and the
      text box stays authoritative.
- [x] `lib/audio/player.ts`: one `AudioContext`, gapless scheduling for raw PCM 16-bit
      24 kHz, `decodeAudioData` for WAV, mute that drops queued audio, and barge-in clear.
- [x] Reconnect UI (header pill + status) and graceful `stt_ready` / `tts_ready`
      degradation from `/api/health`; `tts=false` keeps voice input and answers in text.
- [x] Latency instrumentation: utterance end → first audio byte, shown behind `?debug=1`.
- [x] Live-mode wiring is behind `?mock=0` / `NEXT_PUBLIC_USE_MOCKS=false`; the zero-key
      mock demo still works unchanged.

Exit criteria:
- [x] Verified against a fake `/ws/voice` + fake microphone in Playwright: record → binary
      utterance → transcript → streamed text → audio chunks → barge-in interrupt →
      reconnect without losing the transcript.
- [x] STT/TTS readiness gates and denied-microphone path render without a broken orb.
- [ ] **Remaining (Person 1):** real Hindi/English end-to-end against `/ws/voice`.
      Contract and exact frame sequence are in [`voice-ws-contract.md`](voice-ws-contract.md).

Cut list: WS slips → keep text path; audio queue slips → single-clip playback.

---

## 3. Phase 3 — Doctor Dashboard

**Complete.** (One commit: `feat/web-clinic-phase3`.)

**Goal:** the Wispr-style clinic workspace, fed by mock now and the same typed client live.

Deliverables:
- [x] `/doctor` entry: 1-click demo clinics (Dr. Mahesh — TOKEN, Dr. Nishant — APPOINTMENT)
      plus clinic registration with the TOKEN/APPOINTMENT toggle.
- [x] `/doctor` workspace shell: 220px sidebar (Live Queue, Appointments, Patients & Calls,
      Walk-In QR, Clinic Settings), greeting, availability toggle, right KPI rail with
      Newsreader metrics. Mobile gets a compact top bar and short tab labels.
- [x] Live Queue: now-serving bar, `called_at` chair timer, `Call next token`, online vs
      walk-in badges, symptoms summary, status pills, emergency badge.
- [x] Appointments: date paging, 30-minute slot grid, booked/open/in-chair states.
- [x] Patients & Calls: debounced search by name/phone/`SAATHI-XXXX`, visit history, saved
      transcripts, emergency badge.
- [x] Walk-In QR: QR to `/checkin/{id}`, printable poster (print-only CSS), copy/open link.
- [x] Clinic Settings: hours, fee, average consult, booking mode, working days; availability
      switch in the header. Mock state persists across reloads.
- [x] 5s dashboard polling with stale-poll protection; state survives refresh.

Exit criteria:
- [x] Demo login → queue → call next advances from #03 to #04, timer resets, reload keeps it.
- [x] Transcript search returns the seeded call; empty/loading/error states render.
- [x] Mobile 390px has no horizontal overflow; all five tabs reachable.
- [x] Printable QR poster verified under print media.

The Walk-In QR target route was pulled forward from Phase 4 (see below) so the poster is
not a dead link.

---

## 4. Phase 4 — Integration & Polish

**In progress.** The check-in route was shipped early with Phase 3 to make the doctor QR
poster functional; remaining work is integration and hardening.

Deliverables:
- [x] `/checkin/[doctorId]`: clinic header with live "Now serving", name/phone/reason form,
      giant serif token or slot, `SAATHI-XXXX`, 10s polling, localStorage ticket.
- [x] Walk-in check-in writes into the same mock clinic queue the doctor dashboard polls.
- [ ] Offline retry queue for the check-in POST (ticket currently cached, submission is not
      retried when the network returns).
- [~] Doctor queue freshness: 5s polling is in; SSE only if Person 1 ships it.
- [x] Responsive pass at 390/768/1024/1440 for all three surfaces (360px still to spot-check).
- [x] A11y baseline: reduced motion, focus-visible, dialog focus trap, `aria-live`, labels,
      contrast-checked tokens.
- [ ] Full error taxonomy pass against live endpoints (409, 503, expired ticket, dropped WS).
- [x] PWA: manifest, service worker, offline page, icons.
- [ ] Tests committed to the repo: Vitest/RTL for formatters/validation; Playwright smoke.
- [ ] `docker compose up --build` with no keys → all three routes usable.
- [ ] Demo readiness: 3-minute script, seeded data checklist, README runbook, deck screens.

Exit criteria:
- `docker compose up --build` with no keys → all three routes usable.
- Lighthouse PWA + accessibility ≥ 95 on `/`.
- Acceptance tests #1–#4 relevant to the UI pass; latency p95 comes from Person 1's script.

---

## 5. Risks & mitigations

| Risk | Mitigation |
| --- | --- |
| Backend contract drifts | Types are one file; mock adapter implements the same interface; contract diff is reviewed by both. |
| Fonts/network unavailable at build | All four fonts are self-hosted woff2 (OFL 1.1) with explicit unicode-ranges; the build makes no network calls. |
| ws URL breaks on tunnel | `getWsUrl()` derives from `NEXT_PUBLIC_WS_URL` → API base → current host, with `wss` on https. |
| Phase 2 slips | Text path is first-class in Phase 1 and works without a mic; demo can run text-only. |
| Person 1 backend lands late | `/doctor` and `/checkin` are fully demoable in mock mode; live mode is typed and fails gracefully. The honest status is tracked in [`prd-status.md`](prd-status.md). |
| Doctor dashboard overruns | Cut order: settings → appointments grid → transcript search; queue + KPIs stay. |
| Judge sees unbuilt route | Until Phase 3/4 ships, patient header does not link to `/doctor`; no dead links. |
