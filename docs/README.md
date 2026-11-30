# Saathi — build plans

Two workstreams, two owners, one contract. Read the plan for your role, then keep §5
("contract freeze") in `person-1-build-plan.md` open in a tab.

| File | Owner | Covers |
| --- | --- | --- |
| [`person-1-build-plan.md`](./person-1-build-plan.md) | **Person 1** | `database/`, `apps/backend/`, voice pipeline (STT → LLM → TTS), `docker-compose.yml`, deploy |
| [`person-2-build-plan.md`](./person-2-build-plan.md) | **Person 2** | `apps/web/` — patient voice PWA `/`, doctor dashboard `/doctor`, walk-in QR `/checkin/[doctorId]` |

Spec: [`../SAATHI_PRD_TRD.txt`](../SAATHI_PRD_TRD.txt) (PRD + TRD, §1–§7).

## The three rules that keep this parallel

1. **Contract before code.** The API shapes and WebSocket frames live in
   `person-1-build-plan.md` §5. Person 1 owns changes; Person 2 codes against it with mocks.
2. **Never edit the other person's folder.** `apps/web/` is Person 2's; `apps/backend/` and
   `database/` are Person 1's. Contract changes are messages, not commits.
3. **The judge sentence decides priority:** `docker compose up --build` with no `.env` and no
   API keys must reach `http://localhost:3000` with seeded doctors and a working Hindi voice
   booking. Anything that does not serve that sentence is optional.

## Owner decisions to confirm together (open)

| # | Question | Proposed answer |
| --- | --- | --- |
| 1 | Migrate `apps/web` in place, or a second app? | In place — one app, one deploy |
| 2 | Postgres or SQLite for the demo? | Postgres in `docker compose`; SQLite for fast local dev |
| 3 | Web dev port | `3000` (align `NEXT_PUBLIC_APP_URL`, which currently says 3011) |
| 4 | Keep the old `/chat` + `/settings` routes? | Keep until the 3 clinic routes exist, then retire |
| 5 | Who gets repo access | You are already a collaborator with Write; no fork needed |

## Branches

- `main` — protected; currently only the initial `README.md` commit.
- `feat/pwa-foundation` — the working branch the code actually lives on.
- `docs/build-plans` — these two plans.
- Then: `feat/backend-clinic-api` (Person 1) and `feat/web-clinic-ui` (Person 2).
