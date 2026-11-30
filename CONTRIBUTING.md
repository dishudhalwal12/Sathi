# Contributing to Saathi

Thanks for building with us. This is a hackathon repo — move fast, but keep `main` green.

## Setup

```bash
./scripts/setup.sh          # everything installs inside this folder
source scripts/dev-env.sh
./scripts/dev.sh            # API :8000 + PWA :3000
```

## Layout

| Path | What lives there |
| --- | --- |
| `apps/web/` | Next.js 15 PWA (App Router, TypeScript, Tailwind v4) |
| `apps/backend/` | FastAPI app (routes → services → models), Python 3.12 |
| `scripts/` | Workspace-local tooling (setup, dev, models, audit, clean) |
| `.models/` `.venv/` `.cache/` `.tools/` | Generated, git-ignored — never commit |

## Branching & commits

`main` is protected; never commit directly to it.

| Prefix | Use for |
| --- | --- |
| `feat/…` | New features |
| `fix/…` | Bug fixes |
| `chore/…` | Tooling, deps, docs |
| `refactor/…` | Behaviour-preserving cleanups |

[Conventional Commits](https://www.conventionalcommits.org/):

```
feat(voice): stream TTS while the LLM is still talking
fix(api): keep /api/health alive when models are missing
chore(deps): bump faster-whisper
```

## Before you push

```bash
./scripts/check.sh    # backend: ruff + compile + pytest · web: tsc + next build
```

CI runs the same gates, so a green local run means a green PR.

## Conventions

**Web (TypeScript)**
- App Router only; routes live in `apps/web/app/`, reusable UI in `components/`.
- `lib/api.ts` is the single API client — don't `fetch` backend URLs ad-hoc.
- Strict TypeScript, no `any`; accessible labels/focus rings on every control.
- Styling: Tailwind utilities + the `saathi` tokens in `app/globals.css`. Use
  `cn()` for conditional classes.
- Keep the PWA shell offline-safe: any screen must render with the API down.

**Backend (Python)**
- `routes/` stay thin; logic goes in `services/`.
- Lazy-load ML models; never block startup on a model download.
- All settings come from `app/core/config.py` (pydantic-settings, repo-root `.env`).
- Degrade gracefully: missing models/keys return clear `503`s, never crashes.
- `ruff check app` must pass; add a pytest next to new behaviour.

## This repo is self-contained — keep it that way

Every tool, cache and credential lives inside this folder (see README). When adding
a tool or dependency:

- Don't `npm i -g`, don't `pip install` into the system Python, don't write to `~/`.
- Point any new cache/config env var at `.cache/<tool>` and add it to
  `scripts/dev-env.sh` (+ the shims in `scripts/setup.sh` if the tool supports it).
- Run `./scripts/footprint.sh` before pushing tooling changes — it must report
  **fully self-contained**.

## Adding a screen

```tsx
// apps/web/app/companion/page.tsx
export default function CompanionPage() {
  return <main className="p-6">…</main>
}
```

Add navigation in `components/layout/BottomNav.tsx`, and make sure the route works
offline (cached shell + graceful API failure).

## Adding an API endpoint

1. Schema in `apps/backend/app/schemas/`.
2. Logic in `apps/backend/app/services/`.
3. Thin router in `apps/backend/app/api/routes/`, mounted in `app/api/router.py`.
4. Mirror it in `apps/web/lib/api.ts` with types.
5. Add a pytest and note it in the README API table.

## GitHub login

```bash
./scripts/login.sh
```

Credentials go to `.cache/gh` and git uses a **repo-local** credential helper, so
`~/.gitconfig` and `~/.config/gh` stay untouched.
