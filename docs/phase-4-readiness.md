# Phase 4 readiness — verified 2026-11-30

## Verified on this Mac

| Item | Result |
| --- | --- |
| Mac | Apple M6, 32 GB RAM, 12 CPU cores, 211 GB free disk |
| Docker | Desktop 29.9.3 running, 12 CPUs / 8 GB allocated to the VM |
| Supabase | connected; 4 tables, 6 doctors, 9 bookings, 2 transcripts |
| OpenCode Go | `deepseek-v4.1-flash`, streaming + tool calls working |
| Streaming latency | first content ~2.2–2.7 s with `reasoning_effort: low` |
| Tool call | `check_slots` tool call returned correctly |
| Database | `init.sql` + `seed_demo.sql` applied successfully |

## Required OpenCode Go details

- Base URL: `https://opencode.ai/inference/go/openai/v1`
- Model: `deepseek-v4.1-flash` (DeepSeek V4.1 Flash 1017)
- Headers:
  - `Authorization: Bearer <OPENCODE_API_KEY>`
  - `User-Agent: saathi-backend/1.0` — required; a generic Python UA gets HTTP 403
  - `x-opencode-session: ses_…` — stable per conversation
- Voice latency: send `reasoning_effort: "low"` (or `"minimal"`).
- Caveat: Go is intended for coding agents and monitors traffic for abuse. Use for the demo;
  switch to OpenRouter/direct for production.

## Supabase details

- Project region: Mumbai (ap-south-1)
- `DATABASE_URL` is in the local `.env` (direct port 5432). Backend normalizes
  `postgresql://` to `postgresql+asyncpg://`.
- Schema + seed applied. Do not re-run `init.sql` unless the project is reset.
- Free projects pause after inactivity; open the dashboard before the demo.

## Still blocking full Phase 4

Vishi's `feat/backend-clinic-api` currently has:
schema, patients, walk-in check-in, health.

Missing:
doctors/dashboard/queue-next, appointments, voice tools/agent, `/ws/voice`, Docker compose.

Once those land, merge, run against this Supabase project, wire OpenCode Go, download models,
and test the full voice booking on this Mac before moving to the spare laptop.
