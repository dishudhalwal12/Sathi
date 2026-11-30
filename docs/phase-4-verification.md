# Phase 4 verification — 2026-11-30

**Status:** live clinic stack verified on this Mac. CI on PR #5 passed and merged to `main`
as `8a3a30a`.

## Supabase

- `database/init.sql` + `database/seed_demo.sql` applied to the Supabase project.
- Verified: 4 tables, **6 doctors, 9 bookings, 2 transcripts**.
- The API boots against Supabase with `database.clinic_ready = true`.

## Real LLM (OpenCode Go)

- Endpoint: `https://opencode.ai/inference/go/openai/v1`
- Models verified: `deepseek-v4.1-flash` (tool calling + streaming) and
  `glm-5.3-flash` (used for live voice because it answers in ~2.5 s vs ~6.7 s).
- Required headers: custom `User-Agent` (generic Python UAs get HTTP 403) and
  `x-opencode-session`.
- Tool calls verified: `search_doctors`, `check_availability`, `create_booking`,
  `get_patient_history`.
- Prefetch + fast confirmation path cut the old 3-call flow to one model call for an offer
  and a zero-model-call deterministic confirmation.

## Real speech

- **STT:** faster-whisper small int8 loaded and transcribing Hindi audio.
  Example: `डेंटिस्ट के लिए अपॉइंटमेंट चाही`.
- **TTS:** Kokoro int8 WAV playback verified.
- End-to-end voice turn: Hindi audio → transcript → LLM/tool → booking row in Supabase →
  spoken reply.
- Voice status now returns to `idle` after every turn (fixed a stuck `speaking` state).

## Live UI

- `/patient`: live login, voice/text turn, booking card.
- `/doctor`: demo login returns **Dr. Mahesh Sharma**, live queue, call-next, appointments,
  patients/transcripts, QR and settings.
- `/checkin/{doctorId}`: live token issue and ticket persistence.
- The other agent's landing-page/route redesign is deliberately not included in this merge;
  app routes are `/patient`, `/doctor`, `/checkin/[id]`, `/token`.

## Docker zero-key

- `docker compose up --build` with an empty env file:
  - `db` healthy (Postgres 16 + schema + demo seed)
  - `api` healthy with **`llm_configured=false`**, `stt_ready=true`, `tts_ready=true`,
    `database.clinic_ready=true`
  - `web` healthy
- Models are baked into the API image at build time (Whisper small + Kokoro int8).
- Zero-key UI verified: patient login → text booking → doctor queue → walk-in token.
- With `.env` present, the same stack uses OpenCode Go for the real LLM.
- Local web port was mapped to **3001** only because another local app owns 3000; the
  compose default is 3000.

## Remaining (not Phase 4 blockers)

1. Landing-page redesign is uncommitted work by the other agent; merge it separately.
2. Real doctor auth / rate limiting / lockout are still demo-mode (`ENABLE_DEMO_LOGIN`).
3. First voice turn is ~10 s end-to-end on this Mac (STT ~2.5 s + LLM ~4.8 s + TTS ~1.4 s);
   confirmation turns are ~2.4 s. Optimize streaming before calling the latency production-grade.
4. Spare-laptop + ngrok/Cloudflare public-link test is pending.
