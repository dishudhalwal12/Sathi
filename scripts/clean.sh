#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Wipe every generated artifact inside this repo.
#
#   ./scripts/clean.sh              # build output only
#   ./scripts/clean.sh --deps       # node_modules + caches + venv
#   ./scripts/clean.sh --models     # .models/ weights
#   ./scripts/clean.sh --toolchain  # node / uv / python / gh
#   ./scripts/clean.sh --all        # everything above (keeps git history)
#   ./scripts/clean.sh --dry-run
#
# Nothing outside this folder is touched. Tracked files are never deleted.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

BUILD=(dist coverage .next apps/web/.next apps/web/out apps/backend/data)
DEPS=(node_modules apps/web/node_modules .venv .cache .next)
MODELS=(.models)
TOOLCHAIN=(.tools)

mode="build"
dry_run=0
for arg in "$@"; do
  case "$arg" in
    --build) mode="build" ;;
    --deps) mode="deps" ;;
    --models) mode="models" ;;
    --toolchain) mode="toolchain" ;;
    --all) mode="all" ;;
    --dry-run) dry_run=1 ;;
    -h | --help)
      sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

targets=()
case "$mode" in
  build) targets=("${BUILD[@]}") ;;
  deps) targets=("${DEPS[@]}") ;;
  models) targets=("${MODELS[@]}") ;;
  toolchain) targets=("${TOOLCHAIN[@]}") ;;
  all) targets=("${DEPS[@]}" "${MODELS[@]}" "${TOOLCHAIN[@]}" "${BUILD[@]}") ;;
esac

existing=()
for t in "${targets[@]}"; do
  [ -e "$t" ] && existing+=("$t")
done

if [ ${#existing[@]} -eq 0 ]; then
  echo "Nothing to clean — already tidy."
  exit 0
fi

before=$(du -sk . 2>/dev/null | cut -f1)

echo "Inside $REPO_ROOT, these generated paths will be removed:"
for t in "${existing[@]}"; do
  printf '  %-32s %s\n' "$t" "$(du -sh "$t" 2>/dev/null | cut -f1)"
done

if [ "$dry_run" -eq 1 ]; then
  echo
  echo "Dry run — nothing deleted."
  exit 0
fi

printf '\nProceed? [y/N] '
read -r reply
case "$reply" in
  [yY] | [yY][eE][sS]) ;;
  *)
    echo "Cancelled."
    exit 0
    ;;
esac

for t in "${existing[@]}"; do
  rm -rf -- "$t"
done

after=$(du -sk . 2>/dev/null | cut -f1)
freed=$(((before - after) / 1024))

echo
echo "Cleaned. Reclaimed ~${freed} MB inside this folder."
echo "Tracked files and git history are untouched."
echo
echo "Rebuild with:  ./scripts/setup.sh && ./scripts/dev.sh"
echo "Remove entirely:  drag this folder to the Bin — nothing else was created."
