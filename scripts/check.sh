#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Run every quality gate for both apps.
#
#   ./scripts/check.sh            # backend + web
#   ./scripts/check.sh --backend
#   ./scripts/check.sh --web
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=dev-env.sh
source scripts/dev-env.sh

MODE="all"
for arg in "$@"; do
  case "$arg" in
    --backend) MODE="backend" ;;
    --web) MODE="web" ;;
    -h | --help)
      sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

step() { printf '\n\033[1;35m▸ %s\033[0m\n' "$*"; }

if [ "$MODE" != "web" ]; then
  if [ ! -x .venv/bin/python ]; then
    echo "Python venv missing — run ./scripts/setup.sh first." >&2
    exit 1
  fi

  step "Backend · byte-compile"
  .venv/bin/python -m compileall -q apps/backend/app

  if .venv/bin/python -c "import ruff" >/dev/null 2>&1 || [ -x .venv/bin/ruff ]; then
    step "Backend · ruff"
    (cd apps/backend && ../../.venv/bin/ruff check app)
  else
    step "Backend · ruff (skipped — requirements-dev.txt not installed)"
  fi

  if .venv/bin/python -c "import pytest" >/dev/null 2>&1; then
    step "Backend · pytest"
    (cd apps/backend && ../../.venv/bin/python -m pytest -q)
  else
    step "Backend · pytest (skipped — not installed)"
  fi

  step "Backend · import app"
  (cd apps/backend && ../../.venv/bin/python -c "import app.main; print('app.main imports OK')")
fi

if [ "$MODE" != "backend" ]; then
  if [ ! -d apps/web/node_modules ]; then
    echo "Web dependencies missing — run ./scripts/setup.sh first." >&2
    exit 1
  fi

  step "Web · typecheck"
  (cd apps/web && npx tsc --noEmit)

  step "Web · production build"
  if node -e "const s=require('./apps/web/package.json').scripts||{};process.exit(s.build?0:1)" 2>/dev/null; then
    (cd apps/web && npm run build)
  else
    (cd apps/web && npx next build)
  fi
fi

printf '\n\033[1;32m✓ All checks passed\033[0m\n'
