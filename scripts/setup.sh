#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Sathi — one-shot developer setup
#
# Installs a repo-local Node.js + gh toolchain (no sudo, no global changes),
# then installs npm dependencies. Safe to re-run.
#
# Usage:  ./scripts/setup.sh
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$REPO_ROOT/.tools"
NODE_VERSION="${NODE_VERSION:-26.13.1}"
GH_VERSION="${GH_VERSION:-2.106.0}"
ARCH="$(uname -m)"
OS="$(uname -s)"

info() { printf '\033[1;35m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✓\033[0m %s\n' "$*"; }

mkdir -p "$TOOLS/bin"

# --- Node.js ---------------------------------------------------------------
if [ -x "$TOOLS/node/bin/node" ]; then
  ok "Node.js already installed ($("$TOOLS/node/bin/node" -v))"
else
  case "$OS-$ARCH" in
    Darwin-arm64) NODE_OS="darwin-arm64" ;;
    Darwin-x86_64) NODE_OS="darwin-x64" ;;
    Linux-x86_64) NODE_OS="linux-x64" ;;
    Linux-aarch64) NODE_OS="linux-arm64" ;;
    *) echo "Unsupported platform: $OS-$ARCH" >&2; exit 1 ;;
  esac

  info "Downloading Node.js v$NODE_VERSION ($NODE_OS)"
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/node.tar.gz" \
    "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-$NODE_OS.tar.gz"
  mkdir -p "$TOOLS/node"
  tar -xzf "$tmp/node.tar.gz" -C "$TOOLS/node" --strip-components=1
  rm -rf "$tmp"
  ok "Node.js $("$TOOLS/node/bin/node" -v) installed"
fi

export PATH="$TOOLS/node/bin:$PATH"
export npm_config_prefix="$TOOLS/node"
export npm_config_cache="$REPO_ROOT/.cache/npm"
mkdir -p "$npm_config_cache"

# --- pnpm ------------------------------------------------------------------
if [ -x "$TOOLS/node/bin/pnpm" ]; then
  ok "pnpm already installed ($(pnpm -v))"
else
  info "Installing pnpm"
  npm install -g pnpm@latest --no-fund --no-audit
  ok "pnpm $(pnpm -v) installed"
fi

# --- GitHub CLI (optional but recommended) ---------------------------------
if [ -x "$TOOLS/bin/gh" ]; then
  ok "gh already installed ($("$TOOLS/bin/gh" --version | head -1))"
elif command -v gh >/dev/null 2>&1; then
  ok "gh found on PATH ($(gh --version | head -1))"
else
  case "$OS-$ARCH" in
    Darwin-arm64) GH_ASSET="macOS_arm64.zip" ;;
    Darwin-x86_64) GH_ASSET="macOS_amd64.zip" ;;
    Linux-x86_64) GH_ASSET="linux_amd64.tar.gz" ;;
    Linux-aarch64) GH_ASSET="linux_arm64.tar.gz" ;;
    *) GH_ASSET="" ;;
  esac

  if [ -n "$GH_ASSET" ]; then
    info "Downloading GitHub CLI v$GH_VERSION"
    tmp="$(mktemp -d)"
    url="https://github.com/cli/cli/releases/download/v$GH_VERSION/gh_${GH_VERSION}_${GH_ASSET}"
    curl -fsSL -o "$tmp/gh-archive" "$url"
    case "$GH_ASSET" in
      *.zip) unzip -q -o "$tmp/gh-archive" -d "$tmp/x" ;;
      *) tar -xzf "$tmp/gh-archive" -C "$tmp" && mkdir -p "$tmp/x" && mv "$tmp/gh_${GH_VERSION}_"*/ "$tmp/x/" ;;
    esac
    cp "$tmp/x"/*/bin/gh "$TOOLS/bin/gh"
    chmod +x "$TOOLS/bin/gh"
    rm -rf "$tmp"
    ok "gh $("$TOOLS/bin/gh" --version | head -1) installed"
  else
    ok "Skipping gh (unsupported platform); git + API access still work"
  fi
fi

# --- Dependencies ----------------------------------------------------------
info "Installing dependencies with pnpm"
cd "$REPO_ROOT"
pnpm install --frozen-lockfile 2>/dev/null || pnpm install
ok "Dependencies installed"

# --- Icons -----------------------------------------------------------------
if [ ! -f "$REPO_ROOT/public/pwa-512x512.png" ]; then
  info "Generating PWA icons"
  pnpm icons
fi

cat <<'EOF'

Setup complete.

  source scripts/dev-env.sh   # put node/pnpm/gh on PATH
  pnpm dev                    # http://localhost:5173

EOF
