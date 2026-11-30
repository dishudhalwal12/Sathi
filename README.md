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

## Scripts

| Script | What it does |
| --- | --- |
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
