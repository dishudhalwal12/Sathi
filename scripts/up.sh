#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Saathi — one-click Docker setup (macOS / Linux).
#
#   ./scripts/up.sh              # pull the API image, build web, start, open
#   ./scripts/up.sh --rebuild    # force a local build of both images
#   ./scripts/up.sh --no-pull    # never contact the registry (offline demo)
#   ./scripts/up.sh --fresh      # wipe the database volume first
#   ./scripts/up.sh --down       # stop the stack
#
# No .env, no API keys and no host Python/Node required. The API image is
# pulled prebuilt from ghcr.io (or built locally as a fallback); the compose
# `migrate` service applies the schema; the deterministic receptionist books
# without an LLM key.
#
# Double-click `START-MAC.command` in Finder for the same thing.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

PULL=1
REBUILD=0
FRESH=0
OPEN=1
DOWN=0
for arg in "$@"; do
  case "$arg" in
    --rebuild) REBUILD=1 ;;
    --no-pull) PULL=0 ;;
    --fresh) FRESH=1 ;;
    --no-open) OPEN=0 ;;
    --down) DOWN=1 ;;
    -h | --help)
      sed -n '2,17p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

# Escape hatch for offline demos / air-gapped laptops, also settable as
# SAATHI_LOCAL_BUILD=1 in .env for people who only double-click.
if [ "${SAATHI_LOCAL_BUILD:-0}" = "1" ]; then
  PULL=0
fi

# Docker Desktop does not always put its CLI on PATH for Finder/IDE launches.
for extra in \
  /Applications/Docker.app/Contents/Resources/bin \
  "$HOME/.docker/bin" \
  /usr/local/bin \
  /opt/homebrew/bin \
  /usr/local/share/docker; do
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
  echo
  echo "Diagnostics to copy if you need help:" >&2
  echo "  docker version / docker compose version / uname -m" >&2
  exit 1
}
show_logs() { docker compose logs --no-color --tail=100 2>&1 || true; }
show_state() { docker compose ps 2>&1 || true; }

# ── 1. Docker CLI ───────────────────────────────────────────────────────────
if ! command -v docker >/dev/null 2>&1; then
  if [ -d /Applications/Docker.app ]; then
    export PATH="/Applications/Docker.app/Contents/Resources/bin:$PATH"
  fi
fi
command -v docker >/dev/null 2>&1 ||
  die "Docker Desktop is not installed. Install it (Apple Silicon or Intel build), open it once, then double-click START-MAC.command again: https://www.docker.com/products/docker-desktop/"

# ── 2. Docker engine: start it automatically if it is installed but asleep ──
engine_up() { docker info >/dev/null 2>&1; }

if [ "$DOWN" -eq 1 ]; then
  engine_up || die "Docker Desktop is not running — nothing to stop."
  info "stopping the Saathi stack"
  docker compose down --remove-orphans --timeout 10 >/dev/null 2>&1 || true
  ok "stopped (the database volume is kept; use --fresh on the next run to reset it)"
  exit 0
fi

if ! engine_up; then
  info "Docker Desktop is not running — starting it for you"
  started=0
  if [ "$(uname -s)" = "Darwin" ]; then
    if [ -d /Applications/Docker.app ]; then
      open -a Docker >/dev/null 2>&1 && started=1
    fi
  elif command -v systemctl >/dev/null 2>&1; then
    systemctl start docker >/dev/null 2>&1 && started=1 || true
  fi
  [ "$started" -eq 1 ] || die "Start Docker Desktop manually (wait for 'Engine running'), then run this again."

  waited=0
  printf '  waiting for the Docker engine'
  until engine_up; do
    if [ "$waited" -ge 240 ]; then
      echo
      die "Docker did not become ready within 4 minutes. Open Docker Desktop, wait for 'Engine running', then retry."
    fi
    printf '.'
    sleep 3
    waited=$((waited + 3))
  done
  echo
  ok "Docker engine is ready"
fi

docker compose version >/dev/null 2>&1 ||
  die "Docker Compose v2 is missing. It ships with Docker Desktop — update Docker Desktop."

# ── 3. Which images can we pull? ────────────────────────────────────────────
HOST_ARCH="$(uname -m)"
case "$HOST_ARCH" in
  x86_64 | amd64) IMAGE_ARCH="amd64" ;;
  arm64 | aarch64) IMAGE_ARCH="arm64" ;;
  *) IMAGE_ARCH="" ;;
esac

API_IMAGE="${SAATHI_API_IMAGE:-ghcr.io/dishudhalwal12/saathi-api:latest}"
export SAATHI_API_IMAGE="$API_IMAGE"

# Stop this project and any container left behind by the previous compose file
# (fixed container names, no config hash — compose ignores those otherwise).
stop_stack() {
  docker compose down --remove-orphans --timeout 10 >/dev/null 2>&1 || true
  for legacy in saathi-api saathi-web saathi-db; do
    docker rm -f "$legacy" >/dev/null 2>&1 || true
  done
}

info "stopping any previous Saathi containers"
stop_stack

if [ "$FRESH" -eq 1 ]; then
  info "removing the database volume"
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
fi

# ── 4. Pull the prebuilt API image (the slow-to-build one) ──────────────────
# macOS on Apple Silicon: CI publishes linux/amd64 only. Pulling it would run
# Whisper/Kokoro under emulation (very slow), so build locally instead.
pull_api=0
if [ "$PULL" -eq 1 ] && [ "$REBUILD" -eq 0 ]; then
  if [ "$IMAGE_ARCH" = "arm64" ] && [ "${SAATHI_ALLOW_EMULATION:-0}" != "1" ]; then
    warn "Apple Silicon detected — the published image is linux/amd64, so it will be built locally (2-4 min, weights are cached)."
  else
    pull_api=1
  fi
fi

api_image_present() { docker image inspect "$API_IMAGE" >/dev/null 2>&1; }
force_api_build=0

if [ "$pull_api" -eq 1 ]; then
  info "pulling the prebuilt API image (fast path — ~2 GB, no local build)"
  if ! docker pull --quiet "$API_IMAGE"; then
    warn "could not pull $API_IMAGE — falling back to a local build"
    pull_api=0
  fi
  if [ "$pull_api" -eq 1 ] && api_image_present; then
    img_arch="$(docker image inspect -f '{{.Architecture}}' "$API_IMAGE" 2>/dev/null || true)"
    if [ -n "$IMAGE_ARCH" ] && [ -n "$img_arch" ] && [ "$img_arch" != "$IMAGE_ARCH" ]; then
      warn "pulled image is $img_arch, this machine is $IMAGE_ARCH — building locally instead"
      docker rmi -f "$API_IMAGE" >/dev/null 2>&1 || true
      force_api_build=1
    fi
  fi
fi

# ── 5. Web image: always built locally (its API URL is baked per port) ──────
# Ports are chosen before building so a busy 3000/8000 still works.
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

API_PORT="${API_PORT:-$(choose_port 8000 'API')}"
WEB_PORT="${WEB_PORT:-$(choose_port 3000 'web')}"
export API_PORT WEB_PORT
export NEXT_PUBLIC_API_URL="http://localhost:$API_PORT"
export NEXT_PUBLIC_APP_URL="http://localhost:$WEB_PORT"

info "building the web image (Next.js, no model downloads)…"
if ! docker compose build web; then
  show_logs
  die "the web image failed to build — the log above says why (usually no network to npmjs.com)"
fi

# ── 6. API image: use the pulled one, otherwise build as a fallback ─────────
if [ "$REBUILD" -eq 1 ]; then
  info "building both images locally (--rebuild) — the API image bakes ~600 MB of speech models, expect 10-20 min on a fresh machine"
  if ! docker compose build; then
    show_logs
    die "the local build failed — the log above says why"
  fi
elif [ "$force_api_build" -eq 1 ] || ! api_image_present; then
  info "building the API image locally (first run: pip + ~600 MB of Whisper/Kokoro weights; 10-20 min)"
  if ! docker compose build api; then
    show_logs
    die "the API image failed to build. Check your connection to pypi.org and huggingface.co, then retry."
  fi
fi

# ── 7. Start ────────────────────────────────────────────────────────────────
info "starting the stack"
if ! docker compose up -d --no-build --remove-orphans; then
  sleep 1
  show_state
  show_logs
  die "docker compose up failed — the log above says why"
fi

info "waiting for the API to become healthy (models warm once)…"
deadline=$((SECONDS + 600))
until curl -fsS -m 3 "http://localhost:$API_PORT/api/health" >/dev/null 2>&1; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    show_state
    show_logs
    die "the API did not become healthy within 10 minutes — logs above"
  fi
  sleep 2
done

info "waiting for the web app…"
deadline=$((SECONDS + 180))
until curl -fsS -m 3 "http://localhost:$WEB_PORT/" >/dev/null 2>&1; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    show_state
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
  Rebuild      ./scripts/up.sh --rebuild

EOF

if [ "$OPEN" -eq 1 ]; then
  if command -v open >/dev/null 2>&1; then
    open "http://localhost:$WEB_PORT" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://localhost:$WEB_PORT" >/dev/null 2>&1 || true
  fi
fi
