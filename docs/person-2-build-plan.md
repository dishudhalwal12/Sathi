# Person 2 — Frontend Build Plan (Unified Clinic Web App)

> **You are Person 2.** You own `apps/web/` only: the Next.js 15 App Router UI for the three
> clinic interfaces. Person 1 owns `apps/backend/`, the database, the voice pipeline and Docker —
> and their mirror-image plan is [`person-1-build-plan.md`](./person-1-build-plan.md).
>
> Plans live on `docs/build-plans`. Cut your working branch from `feat/pwa-foundation` @ `4ccdc26`.
> Source of truth: [`SAATHI_PRD_TRD.txt`](../SAATHI_PRD_TRD.txt) — §1 (structure), §2 (design system),
> §5 (all three routes), §7 (build order)

---

## 0. TL;DR — your first 90 minutes, in order

| # | Do this | Why |
| --- | --- | --- |
| 1 | Read §5 of the PRD end to end (3 routes, ~150 lines) | It is the actual spec; everything below is derived from it |
| 2 | **Ask Person 1 the 5 questions in §10** (5 min, unblocks everything) | The backend currently exposes a *different* API than the PRD |
| 3 | Lock the design tokens (§6) in `app/globals.css` | Every component depends on them; changing later touches all files |
| 4 | Create `lib/types.ts` + `lib/mocks.ts` (§5) | Lets you build all 3 routes before the backend exists |
| 5 | Build `/` route (E1) with mocks | It is the demo's first impression and the hardest screen |
| 6 | Build `/doctor` (E2), then `/checkin/[doctorId]` (E3) | `/doctor` unblocks Person 1's QR demo flow |
| 7 | Only then swap mocks → live API (E5) | Integration last, so a broken backend never blocks your UI |

**Rule of the day:** never `fetch()` a backend URL directly. Everything goes through
`lib/api.ts` so mock/live is one switch.

---

## 1. What the repo actually contains today

| Ref | Contents | Reality check |
| --- | --- | --- |
| `main` | a single `Initial commit` with `README.md` | Nothing to build from |
| `feat/pwa-foundation` | the **voice companion PWA** (routes `/`, `/chat`, `/settings`, `/offline`) | This is Person 1's working branch and your base |
| `SAATHI_PRD_TRD.txt` (on that branch) | the **clinic receptionist** spec (`/`, `/doctor`, `/checkin/[doctorId]`) | The target product |

**The mismatch you must resolve on day 1:** the code on the branch is a general-purpose
Hindi/English voice *chat* app (dark violet theme, SSE chat, sessions), while the PRD
describes a *clinic receptionist* with a warm alabaster editorial UI and 3 different routes.
They share a stack (Next.js 15, TypeScript, Tailwind v4, FastAPI, faster-whisper, kokoro TTS),
some plumbing (PWA shell, mic recorder, TTS playback), and nothing else.

Current backend surface (`/api/chat`, `/api/ws/chat`, `/api/stt`, `/api/tts`, `/api/sessions`)
is **not** the PRD surface (`/api/patients`, `/api/doctors`, `/api/bookings`, `/api/checkin`,
`/ws/voice`). Do not wait for it — mock it (§5).

---

## 2. Ownership boundary

**Yours**
- `apps/web/**` — routes, components, hooks, `lib/api.ts`, styles, PWA manifest/service worker copy
- Frontend half of `docker/Dockerfile.web` and the `web` service in `docker-compose.yml` (coordinate edits)

**Not yours — ask, don't edit**
- `apps/backend/**`, `database/init.sql`, `docker-compose.yml` services other than `web`
- `scripts/*.sh` tooling (unless adding a Windows shim, see §3)

**Never do**
- Commit `.venv/`, `.tools/`, `.models/`, `.cache/`, `node_modules/`, `.env`, `.next/`
- Commit directly to `main` (it is protected; use your branch + PR)
- Add WhatsApp/Twilio/analytics SDKs (PRD compliance rule 3)

---

## 3. Local setup — already done on this machine

Your machine is Windows 11 + PowerShell, and the repo's `scripts/setup.sh` / `dev.sh` are
bash-only (they assume `uname`, `tar`, `.venv/bin/python`). They do **not** run here.
I set the environment up natively instead:

| What | Where | Status |
| --- | --- | --- |
| Python venv (3.12) | `.venv\` | ✅ created, all `apps/backend/requirements*.txt` installed |
| Web deps | `apps/web/node_modules\` | ✅ `npm install` done (103 packages) |
| Backend env | `.env` (from `.env.example`) | ✅ created, SQLite default |
| Web env | `apps/web/.env.local` | ✅ created (`NEXT_PUBLIC_API_URL=http://localhost:8000`) |
| Model weights | `.models\` | ⏳ **not downloaded** (~600 MB, only needed for real STT/TTS) |
| Typecheck | — | ✅ `tsc --noEmit` passes on this branch |
| Backend smoke test | — | ✅ `/api/health` → `{"status":"ok","models_ready":{"stt":false,"tts":false}}` (expected without the weights) |

**Run it (two terminals):**

```powershell
# terminal 1 — API on :8000
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --app-dir apps\backend --port 8000

# terminal 2 — web on :3000
cd apps\web; npm run dev
```

Or use the helper I added: `.\scripts\dev.ps1` (starts both, `-ApiOnly` / `-WebOnly`). It binds
both servers to `0.0.0.0` so you can open the app on a phone over Wi-Fi — needed for the QR
walk-in demo. Bare `uvicorn` binds `127.0.0.1` only, which your phone cannot reach.

**Want real voice?** The weights (`~600 MB`) are not downloaded yet. `scripts/models.sh` is
bash, so run it from Git Bash / WSL, or fetch them yourself:

```powershell
# Whisper STT (faster-whisper / CTranslate2)
.\.venv\Scripts\python.exe -m pip install huggingface_hub
$env:HF_HOME = "$PWD\.models\huggingface"
.\.venv\Scripts\hf.exe download Systran/faster-whisper-small

# Kokoro TTS: grab kokoro-v1.0.int8.onnx + voices-v1.0.bin from the kokoro-onnx
# releases page and place both in .models\kokoro\
```

Until then `/api/health` reports `models_ready: {stt:false, tts:false}` and `/api/stt` +
`/api/tts` return `503` — your UI must show a friendly state instead of breaking. Build that in
E5; do not let a missing model block UI work.

**Before you push:**

```powershell
cd apps\web; npx tsc --noEmit        # must be clean
npm run build                        # catches App Router / RSC mistakes
```

> Notes: the web app's `NEXT_PUBLIC_APP_URL` is `http://localhost:3011` in `.env.example`
> while the dev server defaults to `3000` — align it to whatever port you actually demo on.
> Only `NEXT_PUBLIC_*` vars reach the browser; everything else must come from the API.

---

## 4. Branch & PR workflow

```powershell
git switch -c feat/web-clinic-ui origin/feat/pwa-foundation
git pull --rebase origin feat/pwa-foundation   # keep up with Person 1
# ...work...
git add -A
git commit -m "feat(web): patient voice route with orb and auth modal"
git push -u origin feat/web-clinic-ui          # first push asks for GitHub login
```

- Conventional Commits, scopes: `web`, `ui`, `a11y`, `api`, `pwa`.
- One PR per epic (E1, E2, E3…), not one giant PR, so review stays possible.
- Rebase on `feat/pwa-foundation` daily; never merge backwards into their branch.

---

## 5. The contract you build against (mock-first)

Create `apps/web/lib/types.ts` with these types **once**, then `lib/mocks.ts` with fixtures
(use the 6 seed doctors from PRD §3 verbatim — same names, cities, modes, fees).

```ts
export type BookingMode = "TOKEN" | "APPOINTMENT";
export type BookingStatus = "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type BookingSource = "ONLINE_VOICE" | "ONLINE_TEXT" | "OFFLINE_QR";

export interface Patient { id: string; user_code: string; full_name: string; phone: string }
export interface Doctor {
  id: string; full_name: string; clinic_name: string; specialization: string;
  city: string; address: string; consultation_fee: number; booking_mode: BookingMode;
  open_time: string; close_time: string; avg_consult_minutes: number;
  is_accepting_bookings: boolean; current_serving_token: number;
}
export interface Booking {
  id: string; doctor_id: string; booking_date: string; booking_type: BookingMode;
  source: BookingSource; token_number: number | null; slot_time: string | null;
  symptoms_summary: string | null; status: BookingStatus; patient?: Patient;
}
export interface CheckinStatus {
  doctor: Doctor; current_serving_token: number; estimated_wait_mins: number;
  queue_length: number; is_accepting_bookings: boolean;
}
```

**Endpoints to code against** (mock them now, wire later):

| Method | Path | Used by | Returns |
| --- | --- | --- | --- |
| `POST` | `/api/patients/signup` | `/` auth modal | `Patient` |
| `POST` | `/api/patients/login` | `/` auth modal | `Patient` + recent `Booking[]` |
| `GET` | `/api/patients/{id}/history` | `/` + search | `Booking[]`, transcripts |
| `POST` | `/api/doctors/onboard` | `/doctor` register form | `Doctor` |
| `POST` | `/api/doctors/demo-login` | `/doctor` 1-click demo | `Doctor` |
| `GET` | `/api/doctors/{id}/dashboard` | `/doctor` main | `{ doctor, bookings, kpis }` |
| `PATCH` | `/api/doctors/{id}/availability` | `/doctor` toggle | `Doctor` |
| `POST` | `/api/doctors/{id}/queue/next` | `/doctor` Call Next | `{ current_serving_token }` |
| `GET` | `/api/doctors/{id}/patients?q=` | `/doctor` search | `Patient[]` + transcripts |
| `GET` | `/api/checkin/{id}/status` | `/checkin/[doctorId]` | `CheckinStatus` |
| `POST` | `/api/checkin/{id}` | `/checkin/[doctorId]` | `{ user_code, token_number, current_serving_token, estimated_wait_mins }` |
| `WS` | `/ws/voice?patient_id=&city=` | `/` voice session | see frames below |

**Voice WebSocket frames** (this is the one to get right — build the client socket against it):

```jsonc
// server → client, on connect
{ "type": "assistant_message", "text": "Namaste! Main Saathi hoon...", "lang": "hi-en" }
// + a binary frame (WAV bytes) of that greeting

// client → server
<binary audio>                                  // one recorded utterance
{ "type": "text_input", "text": "..." }         // bottom text bar / Wispr Flow

// server → client, per turn
{ "type": "status", "state": "transcribing" | "thinking" | "speaking" | "idle" }
{ "type": "user_transcript", "text": "...", "lang": "hi" }
{ "type": "booking_confirmed", "booking": { /* doctor_name, clinic_name, address, booking_type, token_number, slot_time, booking_date */ } }
{ "type": "assistant_message", "text": "...", "lang": "hi-en" }
<binary WAV>                                    // skip playback when muted
```

**Mock switch** — one flag, in `lib/api.ts`:

```ts
const USE_MOCKS = process.env.NEXT_PUBLIC_USE_MOCKS === "1";
```

Mock WAV playback too: `lib/mocks.ts` can return a silent/tone audio buffer, so the whole
route is demoable with the API switched off.

---

## 6. Design system migration (do this before any component)

The current UI is **dark violet/indigo** (`--color-saathi-*`, `#6d5dfc`, glow, glassmorphism).
The PRD demands **warm alabaster + charcoal, editorial, no accents beyond the 3 status pills**.
Treat this as a replacement, not a theme toggle.

Drop into `app/globals.css` (Tailwind v4 is CSS-first here — **there is no
`tailwind.config.ts`, and the PRD's `src/` folder does not exist; follow the repo, not the
PRD's literal tree**):

| PRD token | Value | CSS var to add |
| --- | --- | --- |
| App shell / sidebar | `#F7F6F3` | `--color-shell` |
| Elevated card / canvas | `#FFFFFF` | `--color-canvas` |
| Subtle inner surface | `#F4F3EF` | `--color-inner` |
| Active nav pill | `#EAE8E2` | `--color-pill` |
| Hairline border (1px) | `#E6E4DD` | `--color-hairline` |
| Primary ink / solid buttons | `#18181B` | `--color-ink` |
| Secondary ink | `#6E6C68` | `--color-ink-muted` |
| Muted micro-label | `#8E8B85` | `--color-ink-subtle` |
| Live / available | `#166534` on `#ECFDF3` | `--color-live-*` |
| Waiting / pending | `#3F3F46` on `#F4F4F5` | `--color-wait-*` |
| Offline QR badge | `#1E3A8A` on `#EFF6FF` | `--color-qr-*` |

- Fonts via `next/font/google`: `Inter` (400/500/600, headings `-0.02em`), `Newsreader`
  (400/500, **only** big KPI numerals), `JetBrains Mono` (11px uppercase, `0.06em`, micro-labels).
- Radii: `16px` containers, `12px` inner cards, `9999px` pills + the orb.
- Shadows: hairline borders + `0 1px 2px rgba(0,0,0,.03)` only.
- Icons: `lucide-react` **only**, `strokeWidth={1.6}`, size 16/18.
- **Forbidden:** orange, neon gradients, rainbow glows, glassmorphism, emojis in UI copy.

Delete `useTheme`'s dark mode from the clinic routes (or force light) — a dark-mode toggle
that nobody asked for is a bug in a demo, and the palette is designed for light only.

Also delete/neutralise the old aesthetic helpers in `globals.css` (`glass`, `text-glow`,
`grid-hairline`), the aurora `BackgroundFX` in `components/layout/AppShell.tsx`, and the violet
gradients inside `ui/Button.tsx` + `ui/ChatBubble.tsx`. They are the "AI slop" the PRD bans.

### 6.1 Reuse map — what exists and what it becomes (saves you hours)

| Existing | Becomes | Change needed |
| --- | --- | --- |
| `components/ui/MicButton.tsx` | `components/patient/VoiceOrb.tsx` | 180px charcoal circle, `Ask` label, 3 states, kill violet rings |
| `hooks/useRecorder.ts` | mic capture for `/ws/voice` | emit 16 kHz mono PCM frames instead of MediaRecorder blobs to `/api/stt` |
| `hooks/useTts.ts` | WS audio playback | play binary WAV frames from the socket, add mute gate, drop `POST /api/tts` |
| `lib/api.ts` (base URL, timeout, `ApiError`) | typed clinic client | replace endpoint functions; keep the transport plumbing — it is good |
| `lib/storage.ts` | patient / doctor / ticket cache | add keys `saathi.patient`, `saathi.doctor`, `saathi.ticket.<doctorId>` |
| `components/layout/Header.tsx` | route-1 header | wordmark + `AudioWaveform` + mono badge + patient pill + mute + Doctor Portal |
| `components/home/QrCard.tsx` | `components/doctor/ClinicQRCard.tsx` | target `/checkin/${doctor.id}`, add print poster CSS |
| `components/ui/{Button,Card,Badge,Spinner,SegmentedControl}.tsx` | rethemed primitives | charcoal/hairline/16px, `strokeWidth 1.6`, no gradients |
| `components/pwa/ServiceWorkerRegistrar.tsx`, `public/sw.js` | clinic shell | add `/doctor`, `/checkin/*` to shell assets; never cache dashboard data |
| `hooks/useOnlineStatus.ts`, `hooks/useHealth.ts` | check-in polling + "API down" states | point at `/api/checkin/{id}/status` |
| `hooks/useSettings.tsx` | pattern to copy | make a `DoctorSessionProvider` the same way |

**Structural blocker:** `components/layout/AppShell.tsx` currently wraps *every* route with the
same header + bottom nav + footer. `/doctor` needs a 220px sidebar and `/checkin` needs a bare
mobile card. Convert `app/` to route groups — `app/(patient)/`, `app/(doctor)/`, `app/(checkin)/`
— each with its own `layout.tsx`, and keep `app/layout.tsx` to fonts + providers only.

---

## 7. Epics & tasks

Estimates assume one focused developer. `⛔` = blocked by Person 1; everything else is yours.

### E0 — Foundation (90 min) — do not skip

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| T0.1 | Decide migration path with Person 1 (§10 Q1) | — | One paragraph written in the PR description |
| T0.2 | Alabaster token set + Inter/Newsreader/JetBrains Mono + light-only | `app/globals.css`, `app/layout.tsx` | A blank page renders `#F7F6F3` with Inter, `tsc` clean |
| T0.3 | `lib/types.ts` + `lib/mocks.ts` (6 seed doctors, sample bookings) | `lib/types.ts`, `lib/mocks.ts` | Types compile; mocks return realistic Hindi/English names |
| T0.4 | Rewrite `lib/api.ts`: typed functions for every endpoint in §5 + `USE_MOCKS` | `lib/api.ts` | Every screen can call `api.patients.signup(...)` etc. |
| T0.5 | Split `AppShell`: route groups `app/(patient)/`, `app/(doctor)/`, `app/(checkin)/` each with its own `layout.tsx`; root layout keeps fonts + providers only (see §6.1) | `app/layout.tsx`, `components/layout/*` | `/`, `/doctor`, `/checkin/x` render their own frames — no shared header leaking into the dashboard |

### E1 — Route 1: Patient Voice PWA `/` (~3h)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| T1.1 | Header: wordmark + `AudioWaveform` + mono badge `VOICE RECEPTIONIST`; right: patient pill `SAATHI-4821 · Switch`, mute toggle, ghost `Doctor Portal →` | `components/patient/PatientHeader.tsx` | Matches §5.1 bullet 1 exactly |
| T1.2 | `VoiceOrb` 180px: idle charcoal + mic + **Ask**; ripple rings on listening/speaking; micro-label states `LISTENING…`, `SAATHI IS SPEAKING…`, `TAP TO SPEAK / INTERRUPT` | `components/patient/VoiceOrb.tsx` | Click starts/stops; states change from WS frames; no rainbow |
| T1.3 | `PatientAuthModal`: Returning (Name/Mobile/UserID → `Continue`) and New (Name/Mobile → generates `SAATHI-XXXX`, shows it in a mono pill, then `Start Voice Call`) | `components/patient/PatientAuthModal.tsx`, `lib/storage.ts` | Survives reload via localStorage; "Switch" clears session |
| T1.4 | `lib/voice-socket.ts`: connect `ws://…/ws/voice?patient_id&city`, handle binary WAV decode → `AudioBufferSourceNode`, status frames, reconnect | `lib/voice-socket.ts`, `lib/audio.ts` | Greeting plays on connect; mute silences it instantly |
| T1.5 | MediaRecorder capture (reuse `hooks/useRecorder.ts`) → binary frames; interrupt on tap | `hooks/useRecorder.ts` | Utterance round-trips; tap orb while speaking stops TTS |
| T1.6 | Permission handshake: `getUserMedia` + `geolocation`; **deny geolocation must not block** (proceed with empty city) | `app/page.tsx` | Denying location still books |
| T1.7 | `TranscriptFeed`: collapsible, both speakers, timestamps, auto-scroll, mono `LIVE TRANSCRIPT` label | `components/patient/TranscriptFeed.tsx` | Scrolls only when user is at bottom |
| T1.8 | `BookingCard` inline on `booking_confirmed` (doctor, clinic, token/slot, address) | `components/shared/BookingCard.tsx` | Renders from the WS payload with no extra fetch |
| T1.9 | `TextInputBar`: bordered input + charcoal send; below, 11px `#8E8B85` — *“Use Wispr Flow app for best results.”* | `components/patient/TextInputBar.tsx` | Sends `text_input`; reply arrives as text **and** voice (respect mute) |

### E2 — Route 2: Doctor Dashboard `/doctor` (~4h)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| T2.1 | `Sidebar` 220px: brand + `Clinic` pill, 5 nav items (Live Queue, Appointments, Patients & Calls, Walk-In QR, Clinic Settings) with active `#EAE8E2` pill; footer `Switch to Patient View` + `Sign Out` | `components/doctor/Sidebar.tsx` | Nav switches tabs without full reload where possible |
| T2.2 | Entry screen: left = 1-click **Demo Clinic Login** (Dr. Mahesh Sharma — TOKEN, Dr. Nishant Kothari — APPOINTMENT); right = **Register New Clinic** (name, clinic, specialization, city/pincode, address, maps URL, hours, fee, **mode toggle**) | `components/doctor/DoctorOnboarding.tsx` | Both demo buttons land on a populated dashboard |
| T2.3 | Dashboard frame: greeting `Good afternoon, Dr. …` + `Accepting Bookings: ON/OFF` pill | `app/doctor/page.tsx` | Toggle persists via API (mock first) |
| T2.4 | Right metric rail 260px: Newsreader KPIs — Today's Visits, Now Serving `#03`, Est. Wait `15 min`, Online vs Walk-In split | `components/doctor/MetricRail.tsx` | Numbers are serif and huge; labels are mono caps |
| T2.5 | `QueueView`: “Now Serving Token #X” bar, live elapsed timer `04:12`, solid charcoal `Call Next Token`, table with `ONLINE VOICE` / `OFFLINE QR` badges, symptoms, status | `components/doctor/QueueView.tsx` | Call Next increments and flips statuses; timer resets |
| T2.6 | `CalendarView`: appointment-grid for APPOINTMENT-mode clinics, booked slots visibly taken, day switcher | `components/doctor/CalendarView.tsx` | Grid derives 30-min slots from open/close times |
| T2.7 | `PatientSearch`: search by name/mobile/`SAATHI-XXXX`; expand → visit history + full AI call transcript | `components/doctor/PatientSearch.tsx` | Debounced, keyboard accessible |
| T2.8 | `ClinicQRCard`: QR (`qrcode.react` is already a dependency) → `${origin}/checkin/${doctor.id}`, `Print Clinic Poster` with print CSS | `components/doctor/ClinicQRCard.tsx` | Printing shows clinic name + QR + instructions, no chrome |
| T2.9 | Refresh strategy: poll dashboard every 10s, optimistic updates for queue actions | `app/doctor/page.tsx` | Two browser tabs stay consistent within 10s |

### E3 — Route 3: Walk-In QR Check-In `/checkin/[doctorId]` (~1.5h)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| T3.1 | Public header: clinic, doctor, specialization + live pill `Now Serving Token #3 · ~20 min wait` | `app/checkin/[doctorId]/page.tsx` | Renders with API down (cached/graceful) |
| T3.2 | Form: Full Name (required), Mobile (required, 10-digit validate), optional Brief Reason → `Get Token Number` | same | Inline errors, no browser default tooltips only |
| T3.3 | Ticket screen: giant serif `Your Token: #08`, mono `Your Saathi ID: SAATHI-4821`, hint *“Save this ID for instant voice follow-ups”*, live `Currently Serving: #03` | `components/checkin/TicketCard.tsx` | Token is the biggest thing on screen (it is read from arm's length) |
| T3.4 | Persist ticket in localStorage keyed by doctor; resume on revisit; poll status every 10s | `lib/storage.ts` | Refresh keeps the same ticket |
| T3.5 | “Not accepting bookings” state + closed-hours state | same | Never a dead blank card |

### E4 — PWA, a11y, polish (~1.5h)

| ID | Task | Files | Done when |
| --- | --- | --- | --- |
| T4.1 | Manifest/theme-color/icon copy for the clinic product (`#F7F6F3`, screenshot fields) | `app/manifest.ts`, `public/*` | Lighthouse installable, no missing-icon warnings |
| T4.2 | Service worker: precache `/`, `/checkin/*` shell; network-first for API; never cache `/doctor` data | `public/sw.js` | Offline `/checkin` still shows the form |
| T4.3 | Offline page copy that makes sense for a clinic | `app/offline/page.tsx` | No “voice companion” leftovers |
| T4.4 | A11y: labels on every input, `aria-live` on transcript + token updates, focus rings, `prefers-reduced-motion` kills the ripple | all components | Keyboard-only booking path works |
| T4.5 | Responsive: `/checkin` 360px-first; `/doctor` collapses rail below 1100px; `/` works at 380px | — | No horizontal scroll at 360px |

### E5 — Integration with Person 1 (~2h, after E1–E3) ⛔

| ID | Task | Done when |
| --- | --- | --- |
| T5.1 | Flip `USE_MOCKS=0`; fix shape mismatches in `lib/api.ts` only | All 3 routes work against the real API |
| T5.2 | Loading / empty / error / 503 (no models) states on every screen | Pulling the API cable degrades, never crashes |
| T5.3 | CORS + `NEXT_PUBLIC_*` URLs agree with Person 1's ports | No console CORS errors on a fresh clone |
| T5.4 | `docker compose up --build` web image works with no keys | `http://localhost:3000` boots from a clean state |

### E6 — Demo readiness (~1h, last)

| ID | Task | Done when |
| --- | --- | --- |
| T6.1 | Run the 4 PRD §7 Hour-3 checks (signup, Hindi voice booking, text fallback w/ mute, QR → Next Token live update) | All 4 pass twice in a row |
| T6.2 | Print the QR poster and scan it from a phone on the same Wi-Fi | Token assigned, screen updates within 10s |
| T6.3 | You own the video segments: orb → transcript → booking card → dashboard → QR | Under 90s of footage, no dead air |

---

## 8. Definition of done (per task)

- [ ] `cd apps/web && npx tsc --noEmit` clean, no `any`, no `@ts-ignore`
- [ ] `npm run build` clean (App Router server/client boundaries respected)
- [ ] Light only, alabaster palette, zero violet/orange/neon, zero emojis in UI copy
- [ ] Works with the API **down** (mock or empty state, never a white screen)
- [ ] Keyboard reachable, labelled, `aria-live` where content streams in
- [ ] 360px viewport: no horizontal scroll
- [ ] No new dependency without a one-line reason in the PR

---

## 9. Contract risks (both of you should agree on these)

1. **Token numbering race** — two walk-ins at once must not get the same token; the frontend
   must trust the server's returned `token_number`, never compute it.
2. **Timestamps** — decide once: ISO strings from the API, formatted in the browser with
   `Asia/Kolkata`. Do not format on the server.
3. **`booking_confirmed` shape** — plain-text fields (`doctor_name`, `clinic_name`) or full
   `Booking`? Pick one now; your card renders whichever arrives.
4. **`/ws/voice` greeting** — sent as JSON *and* binary on connect. If Person 1 only sends
   JSON, your orb still needs to speak; agree on ordering.
5. **No-key mode** — with `OPENROUTER_API_KEY` empty the backend falls back to a deterministic
   engine. Your UI must not assume LLM behaviour (no free-text reasoning in the transcript).

---

## 10. Ask Person 1 these, today (5 minutes, unblocks the whole week)

> Person 1 has already written their proposed answers in
> [`person-1-build-plan.md`](./person-1-build-plan.md) §10. Read them, then confirm or argue —
> anything still unanswered at the end of hour 1 is a blocking risk.

1. **Q1 (blocking):** `feat/pwa-foundation` is a voice *companion* app; the PRD is a clinic
   *receptionist*. Do we (a) migrate `apps/web` in place to the 3 clinic routes [my
   recommendation — one app, one deploy], or (b) start a parallel `apps/clinic-web`?
2. **Q2:** When will `/api/patients`, `/api/doctors`, `/api/bookings`, `/api/checkin/*` and
   `WS /ws/voice` exist, even as stubs? I code to the §5 contract meanwhile — tell me now if
   any field name will differ.
3. **Q3:** Does the demo run on Postgres (`database/init.sql` — missing from the repo) or on
   SQLite like today? It changes nothing for me except seeding/demo data.
4. **Q4:** Ports — 3000 or 3011 for web? (`.env.example` says 3011, README says 3000.)
5. **Q5:** Will you keep `/chat`, `/settings`, `/offline` alive, or can I retire them? I need to
   know before I touch `AppShell`/`BottomNav` (they are shared).

---

## 11. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Backend API never matches the PRD in time | You build against a ghost | Mock-first (E0), integration is a separate epic (E5) |
| Someone else edits `apps/web` on `feat/pwa-foundation` | Merge pain | You own `apps/web`; tell Person 1 to ping before touching it |
| Design-system migration touches every component | A day disappears | Do it in E0, once, before any screen |
| Tailwind v4 has no `tailwind.config.ts` | Copy-pasting the PRD config fails | Tokens live in `globals.css` `@theme` |
| 4-hour plan assumes 2 people in parallel | Slips compound | Order: `/` → `/doctor` → `/checkin`; `/checkin` is cheapest to cut |

---

## 12. Should you fork this repo? — **No.**

- `dishudhalwal12/Sathi` is your team's repo, not a third-party project. Forking creates a
  second copy with its own PR queue and a permanent "keep in sync" chore — for a two-person
  hackathon that is pure overhead.
- **You already have Write access**: a branch from this machine was pushed to that repo
  successfully, so no invite is pending. Just push branches: `feat/web-*` → PR into
  `feat/pwa-foundation` (or `main` once it is real).
- **Fork only if:** you ever lose write access, or you want a private sandbox that cannot break
  the demo repo. If you do fork, still open PRs from the fork into the upstream, and add
  `upstream` as a remote: `git remote add upstream https://github.com/dishudhalwal12/Sathi.git`.
- Since `main` currently holds only a README, there is nothing to protect there yet; the live
  collaboration branch is `feat/pwa-foundation`.

---

## Appendix — quick reference

```powershell
# branch state
git status -sb
git log --oneline -5

# backend sanity
.\.venv\Scripts\python.exe -c "import app.main" --app-dir apps\backend   # or just start uvicorn
curl.exe http://localhost:8000/api/health

# web
cd apps\web
npm run dev            # :3000
npx tsc --noEmit
npm run build
```

**Files you will create (target tree):**

```text
apps/web/
├── app/
│   ├── page.tsx                      # / patient voice
│   ├── doctor/page.tsx               # /doctor
│   ├── checkin/[doctorId]/page.tsx   # /checkin/:id
│   ├── globals.css                   # alabaster tokens
│   └── layout.tsx                    # fonts, light only
├── components/
│   ├── patient/{VoiceOrb,PatientAuthModal,TranscriptFeed,TextInputBar,PatientHeader}.tsx
│   ├── doctor/{Sidebar,QueueView,CalendarView,PatientSearch,DoctorOnboarding,ClinicQRCard,MetricRail}.tsx
│   ├── checkin/TicketCard.tsx
│   ├── shared/BookingCard.tsx
│   └── ui/*                          # reuse + retheme Badge, Button, Card, Spinner
└── lib/{api.ts,types.ts,mocks.ts,voice-socket.ts,audio.ts,storage.ts}
```
