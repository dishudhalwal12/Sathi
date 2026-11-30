# Contributing to Sathi

Thanks for building with us. This is a hackathon repo — move fast, but keep the
main branch green.

## Setup

```bash
./scripts/setup.sh
source scripts/dev-env.sh
pnpm dev
```

### This repo is self-contained — keep it that way

Every tool, cache and credential lives inside this folder by design
(`pnpm-workspace.yaml`, `.npmrc`, `scripts/dev-env.sh`, and the `.tools/bin`
shims all point at `.cache/`). When you add a tool or dependency:

- Don't run `npm install -g` against a system Node; use `pnpm add -D` or the
  repo-local prefix.
- Point any new cache/config env var at `.cache/<tool>` and add it to
  `scripts/dev-env.sh`.
- Before pushing tooling changes, run `./scripts/footprint.sh` — it must report
  **fully self-contained**.
- Need disk back? `./scripts/clean.sh` (never touches tracked files).

### GitHub login

```bash
./scripts/login.sh
```

Credentials are written to `.cache/gh` and git uses a **repo-local** credential
helper, so `~/.gitconfig` and `~/.config/gh` stay untouched.

## Branching

`main` is protected; never commit directly to it.

| Prefix | Use for |
| --- | --- |
| `feat/…` | New features |
| `fix/…` | Bug fixes |
| `chore/…` | Tooling, deps, docs |
| `refactor/…` | Behaviour-preserving cleanups |

```bash
git switch -c feat/onboarding
```

Keep branches short-lived and rebase on `main` before opening a PR.

## Commit messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(chat): add typing indicator
fix(pwa): keep offline banner from flashing on reload
chore(deps): bump vite
docs: explain icon generation
```

## Before you push

```bash
pnpm check     # format check + lint + tests + build
```

If formatting fails, run `pnpm format`. CI runs the same command, so a green
local run means a green PR.

## Pull requests

1. Open a PR against `main` (use `gh pr create --fill`).
2. Fill in the PR template — what changed, how it was tested, screenshots for UI.
3. Keep PRs focused; one concern per PR.
4. Request a review from a teammate; squash-merge once approved and CI is green.

## Code conventions

- **TypeScript strict** — no `any` in application code; prefer `unknown` + guards.
- **Components** live in `src/components`, one exported component per file.
- **Pages** live in `src/pages` and are registered in `src/app/router.tsx` with
  `lazy` loading.
- **Design tokens** live in `src/styles/index.css`; use the `sathi-*` colour scale
  and `Card`/`Button` primitives instead of ad-hoc styles.
- **State**: local state first, `zustand` stores in `src/stores` for shared state.
- **Accessibility**: every interactive element needs a label; keep focus styles
  intact; respect `prefers-reduced-motion`.
- **Tests**: add a test next to the unit you change (`*.test.tsx`).

## Adding a page

```tsx
// src/pages/OnboardingPage.tsx
export function OnboardingPage() {
  return <div className="animate-slide-up">Hello</div>
}
```

```tsx
// src/app/router.tsx — inside the AppShell children
{
  path: 'onboarding',
  lazy: async () => {
    const { OnboardingPage } = await import('@/pages/OnboardingPage')
    return { Component: OnboardingPage }
  },
},
```

## Adding a PWA capability

- New icons → update `public/logo.svg`, run `pnpm icons`.
- New offline API route → add a `runtimeCaching` entry in `vite.config.ts`.
- New manifest field → edit the `manifest` object in `vite.config.ts`
  (type-checked, so typos fail the build).
