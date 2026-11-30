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

fix=0
[ "${1:-}" = "--fix" ] && fix=1

residue=0
credential=0
note() { printf '  %-46s %s\n' "$1" "$2"; }

echo "Sathi footprint audit"
echo "=================================================================="
echo "Project folder: $REPO_ROOT"
echo "Total size:     $(du -sh "$REPO_ROOT" 2>/dev/null | cut -f1)"
echo
echo "Inside the folder:"
for d in node_modules .cache .tools .git dist; do
  [ -e "$d" ] && note "$d" "$(du -sh "$d" 2>/dev/null | cut -f1)"
done

echo
echo "Disk locations tools try to use on macOS:"
check_path() {
  local path="$1" label="$2"
  if [ -e "$path" ]; then
    note "$label" "$(du -sh "$path" 2>/dev/null | cut -f1)  ($path)"
    residue=1
    if [ "$fix" -eq 1 ]; then
      rm -rf -- "$path" && echo "    → removed"
    fi
  else
    note "$label" "absent ✓"
  fi
}

check_path "$HOME/.npm" "npm cache"
check_path "$HOME/.cache/pnpm" "pnpm cache (old location)"
check_path "$HOME/Library/pnpm" "pnpm store (old location)"
check_path "$HOME/Library/Caches/pnpm" "pnpm dlx cache"
check_path "$HOME/Library/Application Support/pnpm" "pnpm app data"
check_path "$HOME/.local/state/pnpm" "pnpm state file"
check_path "$HOME/.local/state/gh" "gh state file"
check_path "$HOME/.config/gh" "gh config (moved to .cache/gh)"
check_path "$HOME/.node-gyp" "node-gyp headers"
check_path "$HOME/.npmrc" "user .npmrc"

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

# macOS may hold the GitHub token in the login Keychain. That is a credential,
# not storage: a few hundred bytes, and only removable explicitly.
if command -v security >/dev/null 2>&1; then
  if security find-generic-password -s "gh:github.com" >/dev/null 2>&1; then
    note "GitHub token in Keychain" "credential only (~0.3 KB)"
    credential=1
  else
    note "GitHub token in Keychain" "absent ✓"
  fi
fi

# Verify pnpm's own resolution stays inside the repo.
if [ -x ".tools/node/bin/pnpm" ]; then
  store=$(PATH="$REPO_ROOT/.tools/bin:$REPO_ROOT/.tools/node/bin:$PATH" \
    pnpm store path 2>/dev/null | tail -1)
  case "$store" in
    "$REPO_ROOT"/*) note "pnpm store resolution" "inside repo ✓" ;;
    *)
      note "pnpm store resolution" "OUTSIDE REPO: ${store:-unknown}"
      residue=1
      ;;
  esac
fi

echo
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
