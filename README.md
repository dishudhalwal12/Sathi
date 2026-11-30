# Sathi

<p align="center">
  <img src="public/pwa-192x192.png" alt="Sathi icon" width="96" height="96" />
</p>

<p align="center">
  <strong>A companion-first progressive web app.</strong><br />
  Installable · offline-ready · mobile-first · TypeScript end to end
</p>

<p align="center">
  <a href="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/dishudhalwal12/Sathi/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-6d5dfc.svg" /></a>
  <img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A520.19-3c873a.svg" />
</p>

---

## What this is

Sathi is a **progressive web app foundation** built for a hackathon: the whole
boring-but-critical layer is already wired so the team can spend its time on
product, not plumbing.

- ⚡ **Vite 8 + React 19 + TypeScript (strict)**
- 🎨 **Tailwind CSS v4** with CSS-first design tokens
- 📲 **Installable PWA** — manifest, generated icons, Workbox service worker,
  auto-update, offline shell, runtime caching
- 🌗 **Light / dark / system theming** persisted locally
- 🧭 **React Router 7** with route-level code splitting
- 🧪 **Vitest + Testing Library** and a passing starter suite
- ✅ **ESLint 10 (flat) + Prettier** and a CI pipeline that enforces them
- 🐙 **GitHub templates** for issues, PRs and Dependabot

## Quick start

```bash
# 1. Install the repo-local toolchain (no sudo) and dependencies
./scripts/setup.sh

# 2. Put node/pnpm/gh on your PATH
source scripts/dev-env.sh

# 3. Run the app
pnpm dev            # http://localhost:5173
```

Already have Node ≥ 20.19 and pnpm on your machine? Then just:

```bash
pnpm install
pnpm dev
```

## Self-contained by design

**Nothing this project needs is stored elsewhere on your Mac.** Every tool,
cache, credential and dependency lives inside this folder, so `Move to Bin`
really means *gone* — no stray `~/.npm`, `~/Library/pnpm` or global installs.

| Path | Contents | Typical size |
| --- | --- | --- |
| `node_modules/` | Installed packages | ~260 MB |
| `.tools/` | Node.js, pnpm, GitHub CLI (repo-local, no sudo) | ~320 MB |
| `.cache/` | pnpm store + metadata, npm cache, gh credentials | 10 MB – 550 MB* |
| `dist/` | Build output | ~4 MB |

\* The pnpm store grows while installing and can be pruned with
`pnpm store prune`; it only ever lives in `.cache/pnpm/store`.

How it stays contained:

- `pnpm-workspace.yaml` points `storeDir` / `cacheDir` at `.cache/` (relative to
  the repo, so it works for anyone who clones it).
- `.npmrc` points npm's cache at `.cache/npm`.
- `scripts/dev-env.sh` exports `PNPM_HOME`, `XDG_STATE_HOME`, `GH_CONFIG_DIR` and
  friends into `.cache/`, and `.tools/bin/pnpm` + `.tools/bin/gh` are shims
  that set the same paths — so even a bare `.tools/bin/pnpm install` stays inside.
- GitHub auth (`scripts/login.sh`) writes to `.cache/gh` and configures a
  **repo-local** git credential helper instead of `~/.gitconfig`.

Audit it yourself, any time:

```bash
./scripts/footprint.sh          # lists anything found outside the folder
./scripts/footprint.sh --fix    # removes the small leftovers, if any
```

The only thing that can sit outside is your GitHub token in the macOS
**Keychain** (~0.3 KB, a credential, not storage). Remove it with:

```bash
security delete-generic-password -s 'gh:github.com'
```

### Reclaiming space

```bash
./scripts/clean.sh --build   # just dist/coverage
./scripts/clean.sh --deps    # node_modules + caches
./scripts/clean.sh --all     # everything generated (keeps git history)
```

## Scripts

| Script | What it does |
| --- | --- |
| `./scripts/setup.sh` | Install the repo-local toolchain + dependencies |
| `./scripts/dev-env.sh` | `source` it to put node/pnpm/gh on PATH with in-repo caches |
| `./scripts/login.sh` | GitHub login with credentials inside `.cache/gh` |
| `./scripts/footprint.sh` | Audit for anything written outside this folder (`--fix`) |
| `./scripts/clean.sh` | Wipe generated files; `--all`, `--deps`, `--build`, `--dry-run` |
| `pnpm dev` | Start the dev server with HMR (exposed on the LAN) |
| `pnpm build` | Type-check, build for production, generate the service worker |
| `pnpm preview` | Serve the production build locally |
| `pnpm typecheck` | Run `tsc -b` across app and config projects |
| `pnpm test` | Run the Vitest suite once |
| `pnpm test:watch` | Vitest in watch mode |
| `pnpm coverage` | Coverage report (`coverage/`) |
| `pnpm lint` / `pnpm lint:fix` | ESLint over the repo |
| `pnpm format` / `pnpm format:check` | Prettier write / check |
| `pnpm check` | Format check → lint → test → build (what CI runs) |
| `pnpm icons` | Regenerate every PWA icon from `public/logo.svg` |

## Project structure

```
.
├── public/                 # Static assets, PWA icons, robots.txt
├── scripts/
│   ├── setup.sh            # One-shot local toolchain + deps
│   ├── dev-env.sh          # PATH / cache bootstrap (source this)
│   ├── login.sh            # GitHub auth contained in .cache/gh
│   ├── footprint.sh        # Audits for writes outside this folder
│   ├── clean.sh            # Reclaims space inside the folder
│   └── generate-icons.mjs  # logo.svg → icons (sharp)
├── src/
│   ├── app/                # App root + router
│   ├── components/
│   │   ├── layout/         # AppShell, BottomNav
│   │   ├── system/         # Theme sync, offline banner, error boundary
│   │   └── ui/             # Button, Card, Badge, Spinner, icons
│   ├── hooks/              # useTheme, useOnlineStatus, usePwaInstall
│   ├── lib/                # cn(), app metadata
│   ├── pages/              # Route screens
│   ├── stores/             # Zustand stores (persisted)
│   ├── styles/             # Tailwind entry + design tokens
│   └── test/               # Vitest setup
├── .github/                # CI, issue/PR templates, Dependabot
└── vite.config.ts          # Vite + Vitest + PWA configuration
```

## PWA notes

- `vite-plugin-pwa` runs in `generateSW` mode; the manifest lives in
  [`vite.config.ts`](vite.config.ts) so it is type-checked with the build.
- Icons are generated from [`public/logo.svg`](public/logo.svg) — edit the SVG and
  run `pnpm icons`. Regenerate the maskable variant with the same command.
- The service worker precaches the app shell and runtime-caches images
  (`CacheFirst`) and `/api/*` (`NetworkFirst`). Tune this in
  [`vite.config.ts`](vite.config.ts).
- Local dev is offline-capable too (`devOptions.enabled`), which makes it easy to
  demo without Wi-Fi.

### Installing during a demo

- **Android / Chrome:** install prompt appears in-app, or menu → *Install app*.
- **iOS / Safari:** Share → *Add to Home Screen*.
- **Desktop:** install icon in the address bar.

## Contributing

Read [`CONTRIBUTING.md`](CONTRIBUTING.md). Short version:

```bash
git switch -c feat/my-feature
# ...code...
pnpm check
git commit -m "feat: add my feature"
git push -u origin feat/my-feature
gh pr create --fill
```

## License

[MIT](LICENSE) © Sathi contributors
