# Phase 4 — setup status in simple words

## What is already done

You did the two things I needed:

- **Supabase database** — created and working. I applied the clinic tables and demo data.
  It currently has 4 tables, 6 doctors, 9 demo bookings and 2 call transcripts.
- **OpenCode Go key** — working. I tested the real model, streaming and tool calling.

This Mac is also ready: 32 GB RAM, 12 CPU cores, 211 GB free disk, Docker installed and
running. We will test everything here first. The spare laptop comes later, only for the
public link.

---

## For Vishi — the one click

1. Install Docker Desktop once (Windows: accept the WSL 2 prompt, restart if asked).
2. `git pull` this repo, then **double-click `START-WINDOWS.cmd`** in the repo root.
3. Wait 2–4 minutes on the first run. The browser opens on its own.

No `.env`, no keys, no Python, no Node. The launcher starts Docker Desktop if it is
asleep, pulls the prebuilt API image (Whisper + Kokoro already inside), builds the web
image, applies the database schema, waits for `/api/health`, and opens the site. If the
pull is blocked, it falls back to a local build automatically.

Manual fallback if a double-click does nothing: open PowerShell in the repo and run
`.\scripts\up.ps1`. The full troubleshooting table is in the main
[`README.md`](../README.md#one-click-demo-judges-start-here).

---

## The LLM decision: OpenCode Go is fine for the demo

We can use **OpenCode Go** instead of OpenRouter because you already pay for it. I tested it:

- Endpoint: `https://opencode.ai/inference/go/openai/v1`
- Model: `deepseek-v4.1-flash` (this is DeepSeek V4.1 Flash 1017)
- Tool calling: works
- Streaming: works
- First text arrives in about 2.2–2.7 seconds with low reasoning effort

Two things to know:

1. The model name must be exactly `deepseek-v4.1-flash`. A name like
   `deepseek/deepseek-v4.1-flash` is rejected.
2. OpenCode Go is officially meant for coding agents, and they monitor traffic for abuse.
   It is fine for our build and hackathon demo, but for a real clinic production launch we
   should switch to OpenRouter or a direct model provider. I will make that a one-line
   setting, not a rewrite.

You do **not** need to create an OpenRouter account right now. It is only a fallback.

---

## Supabase — already configured

I ran the database files and verified:

- 6 seeded doctors
- 9 demo bookings
- 2 demo call transcripts
- Tables: patients, doctors, bookings, call_transcripts

Nothing else for you to do here. Do not share the database password with anyone.

**Project facts (if you need to connect from another machine):**

| | |
| --- | --- |
| Project ref | `ciwckyyhsdqunzeyldow` |
| Region | **Tokyo — `ap-northeast-1`** (not Mumbai; older docs said Mumbai and were wrong) |
| Host to use | `aws-1-ap-northeast-1.pooler.supabase.com` |
| Port | `5432` (session) or `6543` (transaction) |
| User | `postgres.ciwckyyhsdqunzeyldow` |

Do **not** use `db.ciwckyyhsdqunzeyldow.supabase.co` — that host is IPv6-only, which is
the usual reason a connection fails on someone else's laptop or office Wi-Fi. The pooler
host above is IPv4 and works everywhere. Get the password from Dishu privately.

One small thing: free Supabase projects pause after a week of inactivity. Before the demo,
open the Supabase dashboard once so it is awake.

---

## The private file

Your values are in:

```
/Users/dishu/Downloads/saathi/.env
```

It is hidden and ignored by git. Do not send its contents in WhatsApp or chat.

---

## The only real blocker now

Vishi's backend branch `feat/backend-clinic-api` is pushed, but it is only partly done.
It currently has:

- Database schema and demo seed
- Patients
- Walk-in check-in
- Health endpoint

Still missing:

- Doctors dashboard, queue and "call next"
- Appointments
- The voice agent tools
- `/ws/voice`
- Docker compose changes for the clinic stack

He needs to finish and push those. Once that is on GitHub, I will merge it, run the real
voice/booking flow against Supabase and OpenCode Go, and test everything on this Mac before
we touch the spare laptop.

---

## What I will do next

1. Wait for Vishi's remaining backend code.
2. Merge it into `main` through a branch, with tests.
3. Wire OpenCode Go into the backend (User-Agent + session headers + low reasoning effort).
4. Download Whisper and Kokoro models.
5. Start the full stack here.
6. Test real Hindi/Hinglish voice, booking, doctor queue, QR and check-in.
7. Only then set up the spare laptop + ngrok/Cloudflare for a public link.
