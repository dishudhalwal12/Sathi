#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Sathi — local toolchain bootstrap
#
# Sources a workspace-local Node.js / pnpm / gh toolchain and points every
# cache, config and state directory at `.cache/` inside this repo, so nothing
# is written to the rest of the machine.
#
# Usage:   source scripts/dev-env.sh
# ---------------------------------------------------------------------------
# shellcheck shell=bash

SAT_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SAT_REPO_ROOT="$(cd "$SAT_SCRIPT_DIR/.." && pwd)"
SAT_CACHE="$SAT_REPO_ROOT/.cache"

# --- Toolchain on PATH ------------------------------------------------------
for dir in "$SAT_REPO_ROOT/.tools/node/bin" "$SAT_REPO_ROOT/.tools/bin"; do
  if [ -d "$dir" ]; then
    case ":$PATH:" in
      *":$dir:"*) ;;
      *) export PATH="$dir:$PATH" ;;
    esac
  fi
done

# --- Keep npm / pnpm / corepack state inside the repo -----------------------
export npm_config_cache="$SAT_CACHE/npm"
export npm_config_prefix="$SAT_REPO_ROOT/.tools/node"
export PNPM_HOME="$SAT_CACHE/pnpm/home"
export COREPACK_HOME="$SAT_CACHE/corepack"

# --- GitHub CLI: config + state inside the repo ----------------------------
export GH_CONFIG_DIR="$SAT_CACHE/gh"
export XDG_STATE_HOME="$SAT_CACHE/xdg-state"

# --- Browser automation (only if the team adds Playwright/Puppeteer) -------
export PLAYWRIGHT_BROWSERS_PATH="$SAT_CACHE/playwright"
export PUPPETEER_CACHE_DIR="$SAT_CACHE/puppeteer"

# --- Misc tool state --------------------------------------------------------
export NODE_REPL_HISTORY="$SAT_CACHE/node_repl_history"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

mkdir -p \
  "$npm_config_cache" \
  "$PNPM_HOME" \
  "$COREPACK_HOME" \
  "$GH_CONFIG_DIR" \
  "$XDG_STATE_HOME" \
  2>/dev/null || true

export SAT_REPO_ROOT
