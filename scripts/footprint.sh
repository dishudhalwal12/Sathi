#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Audit the machine for anything this project may have left outside its folder.
#
#   ./scripts/footprint.sh          # report
#   ./scripts/footprint.sh --fix    # delete the small known leftovers
#
# Exit code 0 = fully self-contained, 1 = residue found.
# ---------------------------------------------------------------------------
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=dev-env.sh
source scripts/dev-env.sh

fix=0
[ "${1:-}" = "--fix" ] && fix=1

residue=0
credential=0
note() { printf '  %-46s %s\n' "$1" "$2"; }

echo "Saathi footprint audit"
echo "=================================================================="
echo "Project folder: $REPO_ROOT"
echo "Total size:     $(du -sh "$REPO_ROOT" 2>/dev/null | cut -f1)"
echo
echo "Inside the folder:"
for d in .tools .venv .models .cache apps/web/node_modules apps/web/.next .git; do
  [ -e "$d" ] && note "$d" "$(du -sh "$d" 2>/dev/null | cut -f1)"
done

echo
echo "Disk locations tools try to use on macOS:"

# Timestamp marker: anything created before the repo toolchain was installed
# pre-existed this project and is not our footprint.
INSTALL_MARKER=0
if [ -d .tools ]; then
  INSTALL_MARKER=$(stat -f '%B' .tools 2>/dev/null || stat -f '%m' .tools 2>/dev/null || echo 0)
fi

is_preexisting() {
  local p="$1" created
  [ "$INSTALL_MARKER" -eq 0 ] && return 1
  created=$(stat -f '%B' "$p" 2>/dev/null || stat -f '%m' "$p" 2>/dev/null || echo 0)
  [ "$created" -gt 0 ] && [ "$created" -lt "$INSTALL_MARKER" ]
}

check_path() {
  local path="$1" label="$2"
  if [ -e "$path" ]; then
    if is_preexisting "$path"; then
      note "$label" "present, pre-existing (not Saathi) ✓"
      return
    fi
    note "$label" "$(du -sh "$path" 2>/dev/null | cut -f1)  ($path)"
    residue=1
    if [ "$fix" -eq 1 ]; then
      rm -rf -- "$path" && echo "    → removed"
    fi
  else
    note "$label" "absent ✓"
  fi
}

# Node / npm / pnpm
check_path "$HOME/.npm" "npm cache (~/.npm)"
check_path "$HOME/Library/pnpm" "pnpm store (old location)"
check_path "$HOME/Library/Caches/pnpm" "pnpm dlx cache"
check_path "$HOME/.cache/pnpm" "pnpm cache (old location)"
check_path "$HOME/Library/Application Support/pnpm" "pnpm app data"
check_path "$HOME/.local/state/pnpm" "pnpm state file"

# Python / uv / pip
check_path "$HOME/.cache/pip" "pip cache (~/.cache/pip)"
check_path "$HOME/Library/Caches/pip" "pip cache (~/Library/Caches/pip)"
check_path "$HOME/.cache/uv" "uv cache (~/.cache/uv)"
check_path "$HOME/.local/share/uv" "uv data (~/.local/share/uv)"
check_path "$HOME/.local/bin/uv" "uv binary (~/.local/bin)"
check_path "$HOME/.local/lib/python3.12" "global python packages"

# ML model caches
check_path "$HOME/.cache/huggingface" "HF cache (~/.cache/huggingface)"
check_path "$HOME/Library/Caches/huggingface" "HF cache (~/Library/Caches/huggingface)"
check_path "$HOME/.cache/torch" "torch cache (~/.cache/torch)"
check_path "$HOME/Library/Caches/torch" "torch cache (~/Library/Caches/torch)"
check_path "$HOME/.cache/whisper" "whisper cache (~/.cache/whisper)"
check_path "$HOME/.cache/kokoro" "kokoro cache (~/.cache/kokoro)"
check_path "$HOME/Library/Caches/ms-playwright" "playwright browsers"
check_path "$HOME/Library/Caches/puppeteer" "puppeteer browsers"

# GitHub CLI
check_path "$HOME/.config/gh" "gh config (moved to .cache/gh)"
check_path "$HOME/.local/state/gh" "gh state file"

if [ -f "$HOME/.gitconfig" ]; then
  if grep -q "gh auth git-credential" "$HOME/.gitconfig" 2>/dev/null; then
    note "global git credential helper" "points at gh ($HOME/.gitconfig)"
    residue=1
    if [ "$fix" -eq 1 ]; then
      git config --global --unset-all 'credential.https://github.com.helper' 2>/dev/null &&
        echo "    → removed global gh credential helper"
    fi
  else
    note "global .gitconfig" "exists, unrelated ✓"
  fi
else
  note "global .gitconfig" "absent ✓"
fi

# macOS Keychain may hold the GitHub token — a credential, not storage.
if command -v security >/dev/null 2>&1; then
  if security find-generic-password -s "gh:github.com" >/dev/null 2>&1; then
    note "GitHub token in Keychain" "credential only (~0.3 KB)"
    credential=1
  else
    note "GitHub token in Keychain" "absent ✓"
  fi
fi

echo
echo "Path resolution (must all point inside the repo):"
check_inside() {
  local label="$1" path="$2"
  case "$path" in
    "$REPO_ROOT"/*) note "$label" "inside repo ✓" ;;
    "$REPO_ROOT") note "$label" "inside repo ✓" ;;
    *)
      note "$label" "OUTSIDE REPO: ${path:-<unset>}"
      residue=1
      ;;
  esac
}

[ -n "${VIRTUAL_ENV:-}" ] && check_inside "VIRTUAL_ENV" "$VIRTUAL_ENV"
[ -n "${HF_HOME:-}" ] && check_inside "HF_HOME" "$HF_HOME"
[ -n "${PIP_CACHE_DIR:-}" ] && check_inside "PIP_CACHE_DIR" "$PIP_CACHE_DIR"
[ -n "${UV_CACHE_DIR:-}" ] && check_inside "UV_CACHE_DIR" "$UV_CACHE_DIR"
[ -n "${npm_config_cache:-}" ] && check_inside "npm_config_cache" "$npm_config_cache"
[ -n "${XDG_CACHE_HOME:-}" ] && check_inside "XDG_CACHE_HOME" "$XDG_CACHE_HOME"

# Bare-tool containment: shims must keep state inside the repo even with no env.
if [ -x .tools/bin/uv ]; then
  uv_cache=$(env -i HOME=/tmp/saathi-audit PATH="$REPO_ROOT/.tools/bin:/usr/bin:/bin" \
    ./.tools/bin/uv cache dir 2>/dev/null | tail -1)
  check_inside "uv (bare, via shim)" "$uv_cache"
fi
if [ -x .venv/bin/python ]; then
  py_home=$(env -i HOME=/tmp/saathi-audit PATH="$REPO_ROOT/.venv/bin:/usr/bin:/bin" \
    .venv/bin/python -c 'import os;print(os.environ.get("HF_HOME",""))' 2>/dev/null | tail -1)
  check_inside "python defaults (bare venv)" "$py_home"
fi
if [ -x .tools/bin/pnpm ]; then
  pnpm_store=$(env -i HOME=/tmp/saathi-audit PATH="$REPO_ROOT/.tools/bin:/usr/bin:/bin" \
    ./.tools/bin/pnpm store path 2>/dev/null | tail -1)
  check_inside "pnpm store (bare, via shim)" "$pnpm_store"
fi

echo
# --- Docker Desktop ---------------------------------------------------------
# The one thing that cannot live inside this folder: Docker keeps images,
# build cache and the database volume in its own VM disk. macOS counts that
# disk as System Data, so it looks like the project leaked 20+ GB even though
# the folder is clean. Report it, and point at the one-command fix.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  vm_disk="$HOME/Library/Containers/com.docker.docker"
  if [ -e "$vm_disk" ]; then
    vm_size=$(du -sh "$vm_disk" 2>/dev/null | cut -f1)
    build_cache=$(docker system df --format '{{.Type}}|{{.Size}}' 2>/dev/null |
      awk -F'|' 'tolower($1) ~ /build/ {print $2; exit}')
    note "Docker Desktop VM disk" "present, ${vm_size:-?} (outside folder)"
    [ -n "$build_cache" ] && note "  of which build cache" "$build_cache"
    note "  reclaim it with" "./scripts/clean.sh --docker"
  fi
fi

if [ "$residue" -eq 0 ]; then
  echo "Result: fully self-contained. Deleting the folder leaves nothing behind."
  if [ "$credential" -eq 1 ]; then
    echo
    echo "Note: your GitHub login lives in the macOS Keychain (not in the folder)."
    echo "To remove it too:  security delete-generic-password -s 'gh:github.com'"
  fi
  exit 0
fi

echo "Result: residue found outside the folder."
[ "$fix" -eq 0 ] && echo "Re-run with --fix (in your own Terminal) to remove it."
exit 1
