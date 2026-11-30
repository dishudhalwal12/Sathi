#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Saathi — workspace-local toolchain + cache bootstrap
#
# EVERYTHING this project needs lives inside this folder. Nothing is written to
# ~, ~/Library/Caches, /usr/local or any system location.
#
#   .tools/    node, npm, pnpm, gh, uv, managed Python 3.12
#   .venv/     Python virtual environment (FastAPI backend)
#   .cache/    pip/uv/npm/pnpm stores, HF/XDG caches, gh credentials
#   .models/   Whisper + Kokoro (+ optional Veena) weights
#
# Usage:   source scripts/dev-env.sh
# ---------------------------------------------------------------------------
# shellcheck shell=bash

SAT_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"
SAT_REPO_ROOT="$(cd "$SAT_SCRIPT_DIR/.." && pwd)"
SAT_CACHE="$SAT_REPO_ROOT/.cache"
SAT_MODELS="$SAT_REPO_ROOT/.models"

# --- Toolchain on PATH ------------------------------------------------------
for dir in "$SAT_REPO_ROOT/.tools/node/bin" "$SAT_REPO_ROOT/.tools/bin"; do
  if [ -d "$dir" ]; then
    case ":$PATH:" in
      *":$dir:"*) ;;
      *) export PATH="$dir:$PATH" ;;
    esac
  fi
done

# --- Python (virtualenv) ----------------------------------------------------
if [ -d "$SAT_REPO_ROOT/.venv/bin" ]; then
  export VIRTUAL_ENV="$SAT_REPO_ROOT/.venv"
  case ":$PATH:" in
    *":$SAT_REPO_ROOT/.venv/bin:"*) ;;
    *) export PATH="$SAT_REPO_ROOT/.venv/bin:$PATH" ;;
  esac
fi
export PYTHONDONTWRITEBYTECODE=1
export PIP_DISABLE_PIP_VERSION_CHECK=1

# --- uv / pip (managed Python + caches inside the repo) ---------------------
export UV_CACHE_DIR="$SAT_CACHE/uv"
export UV_PYTHON_INSTALL_DIR="$SAT_REPO_ROOT/.tools/python"
export UV_TOOL_DIR="$SAT_CACHE/uv-tools"
export UV_PYTHON_PREFERENCE="${UV_PYTHON_PREFERENCE:-only-managed}"
export UV_LINK_MODE="${UV_LINK_MODE:-hardlink}"
export PIP_CACHE_DIR="$SAT_CACHE/pip"
export PIP_NO_INPUT=1

# --- Node / npm / pnpm ------------------------------------------------------
export npm_config_cache="$SAT_CACHE/npm"
export npm_config_prefix="$SAT_REPO_ROOT/.tools/node"
export npm_config_fund=false
export npm_config_audit=false
export PNPM_HOME="$SAT_CACHE/pnpm/home"
export COREPACK_HOME="$SAT_CACHE/corepack"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# --- Models & ML runtime caches (all inside .models / .cache) ---------------
export HF_HOME="$SAT_MODELS/huggingface"
export HF_HUB_CACHE="$SAT_MODELS/huggingface/hub"
export TRANSFORMERS_CACHE="$SAT_MODELS/huggingface/hub"
export HF_DATASETS_CACHE="$SAT_MODELS/huggingface/datasets"
export TORCH_HOME="$SAT_MODELS/torch"
export XDG_CACHE_HOME="$SAT_CACHE"
export XDG_DATA_HOME="$SAT_CACHE/xdg-data"
export XDG_STATE_HOME="$SAT_CACHE/xdg-state"
export MPLCONFIGDIR="$SAT_CACHE/matplotlib"
export NLTK_DATA="$SAT_CACHE/nltk"
export KOKORO_MODEL_DIR="$SAT_MODELS/kokoro"
export WHISPER_MODEL_DIR="$SAT_MODELS/whisper"

# --- GitHub CLI: config + state inside the repo ----------------------------
export GH_CONFIG_DIR="$SAT_CACHE/gh"

# --- Browser automation (only if added later) ------------------------------
export PLAYWRIGHT_BROWSERS_PATH="$SAT_CACHE/playwright"
export PUPPETEER_CACHE_DIR="$SAT_CACHE/puppeteer"

# --- Telemetry / update notifiers (never phone home or write outside) ------
export DO_NOT_TRACK=1
export HF_HUB_DISABLE_TELEMETRY=1
export ORT_DISABLE_TELEMETRY=1
export NEXT_TELEMETRY_DISABLED=1
export DISABLE_TELEMETRY=1

# --- Misc ------------------------------------------------------------------
export NODE_REPL_HISTORY="$SAT_CACHE/node_repl_history"
export PYTHON_HISTORY="$SAT_CACHE/python_history"
export DOTENV_CONFIG_PATH="${DOTENV_CONFIG_PATH:-$SAT_REPO_ROOT/.env}"

mkdir -p \
  "$npm_config_cache" "$PNPM_HOME" "$COREPACK_HOME" "$GH_CONFIG_DIR" \
  "$UV_CACHE_DIR" "$PIP_CACHE_DIR" "$HF_HOME" "$TORCH_HOME" \
  "$KOKORO_MODEL_DIR" "$WHISPER_MODEL_DIR" "$XDG_CACHE_HOME" \
  "$XDG_DATA_HOME" "$XDG_STATE_HOME" "$MPLCONFIGDIR" \
  2>/dev/null || true

export SAT_REPO_ROOT SAT_CACHE SAT_MODELS
