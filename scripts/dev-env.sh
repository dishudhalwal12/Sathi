#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Sathi — local toolchain bootstrap
#
# Sources a workspace-local Node.js / pnpm / gh toolchain and keeps every
# package-manager cache inside the repo so nothing writes outside it.
#
# Usage:   source scripts/dev-env.sh
# ---------------------------------------------------------------------------
# shellcheck shell=bash

SAT_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SAT_REPO_ROOT="$(cd "$SAT_SCRIPT_DIR/.." && pwd)"

# Local toolchain (installed by scripts/setup.sh)
if [ -d "$SAT_REPO_ROOT/.tools/node/bin" ]; then
  case ":$PATH:" in
    *":$SAT_REPO_ROOT/.tools/node/bin:"*) ;;
    *) export PATH="$SAT_REPO_ROOT/.tools/node/bin:$PATH" ;;
  esac
fi
if [ -d "$SAT_REPO_ROOT/.tools/bin" ]; then
  case ":$PATH:" in
    *":$SAT_REPO_ROOT/.tools/bin:"*) ;;
    *) export PATH="$SAT_REPO_ROOT/.tools/bin:$PATH" ;;
  esac
fi

# Keep npm / pnpm state inside the repo (sandbox-friendly, disposable).
export npm_config_cache="${SAT_REPO_ROOT}/.cache/npm"
export npm_config_prefix="${SAT_REPO_ROOT}/.tools/node"
export npm_config_state_dir="${SAT_REPO_ROOT}/.cache/pnpm-state"
export npm_config_store_dir="${SAT_REPO_ROOT}/.pnpm-store"
export PNPM_HOME="${SAT_REPO_ROOT}/.cache/pnpm-home"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
export NODE_ENV="${NODE_ENV:-development}"

mkdir -p "$npm_config_cache" "$PNPM_HOME" 2>/dev/null || true

export SAT_REPO_ROOT
