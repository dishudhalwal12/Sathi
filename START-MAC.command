#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Saathi — double-click me on macOS (or run `./START-MAC.command`).
# Starts Docker Desktop if it is asleep, pulls the prebuilt API image, builds
# the web image, waits for health, and opens the browser.
# First run on a new machine: 2-4 minutes.
# ---------------------------------------------------------------------------
set -euo pipefail
cd "$(dirname "$0")"
exec ./scripts/up.sh "$@"
