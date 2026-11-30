#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Run the full stack locally (API + PWA) with one command.
#
#   ./scripts/dev.sh                 # API :8000 + web :3000
#   ./scripts/dev.sh --api-only
#   ./scripts/dev.sh --web-only
#
# Ctrl-C stops both. Every cache/model stays inside this folder.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=dev-env.sh
source scripts/dev-env.sh

MODE="all"
for arg in "$@"; do
  case "$arg" in
    --api-only) MODE="api" ;;
    --web-only) MODE="web" ;;
    -h | --help)
      sed -n '2,9p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

if [ ! -x "$REPO_ROOT/.venv/bin/uvicorn" ]; then
  echo "Python venv missing. Run ./scripts/setup.sh first." >&2
  exit 1
fi
if [ ! -d "$REPO_ROOT/apps/web/node_modules" ]; then
  echo "Web dependencies missing. Run ./scripts/setup.sh first." >&2
  exit 1
fi

pids=()
cleanup() {
  trap - INT TERM EXIT
  for pid in "${pids[@]:-}"; do
    [ -n "${pid:-}" ] && kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

if [ "$MODE" != "web" ]; then
  (
    cd apps/backend
    exec "$REPO_ROOT/.venv/bin/uvicorn" app.main:app \
      --reload --host 0.0.0.0 --port "${API_PORT:-8000}"
  ) &
  pids+=($!)
  echo "▸ API  http://localhost:${API_PORT:-8000}/api/health  (docs: /docs)"
fi

if [ "$MODE" != "api" ]; then
  (
    cd apps/web
    exec npm run dev
  ) &
  pids+=($!)
  echo "▸ Web  http://localhost:3000"
fi

echo
echo "Press Ctrl-C to stop."
wait
