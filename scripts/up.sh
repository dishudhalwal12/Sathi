#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Saathi — one-command Docker setup (macOS / Linux).
#
#   ./scripts/up.sh              # build if needed, start everything, wait healthy
#   ./scripts/up.sh --no-build   # reuse the images already on this machine
#   ./scripts/up.sh --fresh      # wipe the database volume first
#   ./scripts/up.sh --down       # stop the stack
#
# No .env, no API keys and no host Python/Node required: the api image bakes
# Whisper + Kokoro, the compose `migrate` service applies the schema, and the
# deterministic receptionist books without an LLM key.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

BUILD=1
FRESH=0
OPEN=1
DOWN=0
for arg in "$@"; do
  case "$arg" in
    --no-build) BUILD=0 ;;
    --fresh) FRESH=1 ;;
    --no-open) OPEN=0 ;;
    --down) DOWN=1 ;;
    -h | --help)
      sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

# Docker Desktop does not always put its CLI on PATH for Finder/IDE launches.
for extra in /Applications/Docker.app/Contents/Resources/bin "$HOME/.docker/bin" /usr/local/bin /opt/homebrew/bin; do
  [ -d "$extra" ] || continue
  case ":$PATH:" in
    *":$extra:"*) ;;
    *) PATH="$extra:$PATH" ;;
  esac
done
export PATH

info() { printf '\033[1;35m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*"; }
die() {
  printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}
show_logs() { docker compose logs --no-color --tail=80 2>&1 || true; }

command -v docker >/dev/null 2>&1 ||
  die "Docker is not installed. Install Docker Desktop first: https://www.docker.com/products/docker-desktop/"
docker info >/dev/null 2>&1 ||
  die "Docker Desktop is not running. Start it, wait for 'Engine running', then run this script again."
docker compose version >/dev/null 2>&1 ||
  die "Docker Compose v2 is required (it ships with Docker Desktop)."

# Stop this project and any container left behind by the previous compose file
# (fixed container names, no config hash — compose ignores those otherwise).
stop_stack() {
  docker compose down --remove-orphans --timeout 10 >/dev/null 2>&1 || true
  for legacy in saathi-api saathi-web saathi-db; do
    docker rm -f "$legacy" >/dev/null 2>&1 || true
  done
}

if [ "$DOWN" -eq 1 ]; then
  info "stopping the Saathi stack"
  stop_stack
  ok "stopped (the database volume is kept; use --fresh on the next run to reset it)"
  exit 0
fi

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1; }

choose_port() { # preferred label
  local port=$1
  while port_busy "$port"; do
    warn "port $port is in use by another program ($2); trying $((port + 1))" >&2
    port=$((port + 1))
    [ "$port" -gt 65000 ] && die "no free port left — stop something and re-run"
  done
  printf '%s' "$port"
}

# Always start from a clean slate so a stale container cannot keep holding a port.
info "stopping any previous Saathi containers"
stop_stack

if [ "$FRESH" -eq 1 ]; then
  info "removing the database volume"
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
fi

API_PORT="${API_PORT:-$(choose_port 8000 'API')}"
WEB_PORT="${WEB_PORT:-$(choose_port 3000 'web')}"
export API_PORT WEB_PORT
export NEXT_PUBLIC_API_URL="http://localhost:$API_PORT"
export NEXT_PUBLIC_APP_URL="http://localhost:$WEB_PORT"

if [ "$BUILD" -eq 1 ]; then
  info "starting the stack (first run builds images and bakes ~600 MB of models)"
else
  info "starting the stack from existing images"
fi

up_args=(up -d)
[ "$BUILD" -eq 1 ] && up_args+=(--build)
if ! docker compose "${up_args[@]}"; then
  sleep 1
  show_logs
  die "docker compose up failed — the logs above say why"
fi

info "waiting for the API to become healthy (models warm once)…"
deadline=$((SECONDS + 600))
until curl -fsS -m 3 "http://localhost:$API_PORT/api/health" >/dev/null 2>&1; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    show_logs
    die "the API did not become healthy within 10 minutes — logs above"
  fi
  sleep 2
done

info "waiting for the web app…"
deadline=$((SECONDS + 180))
until curl -fsS -m 3 "http://localhost:$WEB_PORT/" >/dev/null 2>&1; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    show_logs
    die "the web app did not answer within 3 minutes — logs above"
  fi
  sleep 2
done

health="$(curl -fsS "http://localhost:$API_PORT/api/health" || true)"
echo "$health" | grep -q '"stt_ready":true' || warn "speech-to-text is not ready yet (models still warming?)"
echo "$health" | grep -q '"tts_ready":true' || warn "text-to-speech is not ready yet (models still warming?)"

ok "Saathi is running"
cat <<EOF

  Web app      http://localhost:$WEB_PORT
  API docs     http://localhost:$API_PORT/docs
  Health       http://localhost:$API_PORT/api/health
  Logs         docker compose logs -f
  Stop         ./scripts/up.sh --down
  Reset        ./scripts/up.sh --fresh

EOF

if [ "$OPEN" -eq 1 ]; then
  if command -v open >/dev/null 2>&1; then
    open "http://localhost:$WEB_PORT" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://localhost:$WEB_PORT" >/dev/null 2>&1 || true
  fi
fi
