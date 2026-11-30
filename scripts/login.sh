#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Log the GitHub CLI in *without* writing anything to your home directory.
#
#   ./scripts/login.sh
#
# Credentials go to .cache/gh (git-ignored). Git is pointed at a repo-local
# credential helper, and any global helper gh tries to install is removed.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# shellcheck source=dev-env.sh
source scripts/dev-env.sh

GH="$REPO_ROOT/.tools/bin/gh"
if [ ! -x "$GH" ]; then
  echo "gh is not installed yet. Run ./scripts/setup.sh first." >&2
  exit 1
fi

echo "Logging in to GitHub (credentials stay in .cache/gh)…"
"$GH" auth login --hostname github.com --git-protocol https --web

# --- Keep git credentials repo-local ---------------------------------------
echo
echo "Pointing git at a repo-local credential helper…"
git config --local 'credential.https://github.com.helper' \
  "!GH_CONFIG_DIR='$REPO_ROOT/.cache/gh' XDG_STATE_HOME='$REPO_ROOT/.cache/xdg-state' '$GH' auth git-credential"

# gh may have written a global helper; remove it so the machine stays clean.
if git config --global --get-all 'credential.https://github.com.helper' >/dev/null 2>&1; then
  git config --global --unset-all 'credential.https://github.com.helper' || true
  echo "Removed the global credential helper gh installed."
fi

echo
echo "Verifying…"
"$GH" auth status
"$GH" api user --jq '"Authenticated as @" + .login' 2>/dev/null || true

echo
echo "Done. Credentials live in .cache/gh — deleting the repo removes them."
