#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Download every model weight STRICTLY into ./.models/
#
#   ./scripts/models.sh            # required: Kokoro ONNX TTS + Whisper small STT
#   ./scripts/models.sh --large    # also faster-whisper-large-v3-turbo (host)
#   ./scripts/models.sh --veena    # also Veena TTS + SNAC (optional, MPS/GPU)
#   ./scripts/models.sh --verify   # only report what is present
#
# Re-runs are cheap: existing files are kept unless --force is passed.
# ---------------------------------------------------------------------------
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=dev-env.sh
source scripts/dev-env.sh

WITH_LARGE=0
WITH_VEENA=0
FORCE=0
VERIFY_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --large) WITH_LARGE=1 ;;
    --veena) WITH_VEENA=1 ;;
    --force) FORCE=1 ;;
    --verify) VERIFY_ONLY=1 ;;
    -h | --help)
      sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

info() { printf '\033[1;35m▸\033[0m %s\n' "$*"; }
ok() { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*"; }

mkdir -p "$KOKORO_MODEL_DIR" "$HF_HOME" "$TORCH_HOME"

KOKORO_BASE="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"

fetch() { # url dest
  local url="$1" dest="$2" tmp="$2.part"
  if [ -s "$dest" ] && [ "$FORCE" -eq 0 ]; then
    ok "$(basename "$dest") already present"
    return
  fi
  info "downloading $(basename "$dest")"
  curl -fL --retry 3 --retry-delay 2 -C - -o "$tmp" "$url"
  mv "$tmp" "$dest"
}

hf_download() { # repo_id
  local repo="$1"
  [ -x "$REPO_ROOT/.venv/bin/python" ] || {
    warn "venv missing — run ./scripts/setup.sh first"
    return 1
  }
  info "huggingface: $repo → $HF_HOME"
  "$REPO_ROOT/.venv/bin/python" - "$repo" <<'PY'
import sys
from huggingface_hub import snapshot_download

repo = sys.argv[1]
path = snapshot_download(
    repo_id=repo,
    allow_patterns=[
        "*.json", "*.txt", "*.bin", "*.model", "*.onnx", "*.safetensors", "*.npz",
    ],
)
print(f"  → {path}")
PY
}

if [ "$VERIFY_ONLY" -eq 0 ]; then
  # A killed download leaves hub/.locks behind and filelock then waits on it
  # forever without printing anything. This script is the only writer of the
  # cache, so anything still there was abandoned by an earlier run.
  if [ -d "$HF_HOME/hub/.locks" ]; then
    warn "clearing stale Hugging Face locks in $HF_HOME/hub/.locks"
    rm -rf "$HF_HOME/hub/.locks"
  fi

  # ── Kokoro ONNX (required) ────────────────────────────────────────────────
  fetch "$KOKORO_BASE/kokoro-v1.0.int8.onnx" "$KOKORO_MODEL_DIR/kokoro-v1.0.int8.onnx"
  fetch "$KOKORO_BASE/voices-v1.0.bin" "$KOKORO_MODEL_DIR/voices-v1.0.bin"

  # ── Whisper STT (required, CPU default) ───────────────────────────────────
  hf_download "Systran/faster-whisper-small" || true

  # ── Optional: high-accuracy host model ────────────────────────────────────
  if [ "$WITH_LARGE" -eq 1 ]; then
    hf_download "mobiuslabsgmbh/faster-whisper-large-v3-turbo" || true
  fi

  # ── Optional: Veena expressive TTS + SNAC codec ───────────────────────────
  if [ "$WITH_VEENA" -eq 1 ]; then
    hf_download "maya-research/veena-tts" || true
    hf_download "hubertsiuzdak/snac_24khz" || true
  fi
fi

echo
echo "Model inventory (all inside $REPO_ROOT/.models):"
du -sh "$KOKORO_MODEL_DIR" "$HF_HOME" 2>/dev/null || true
echo
if [ -s "$KOKORO_MODEL_DIR/kokoro-v1.0.int8.onnx" ] && [ -s "$KOKORO_MODEL_DIR/voices-v1.0.bin" ]; then
  ok "Kokoro TTS ready (int8 ONNX + voices)"
else
  warn "Kokoro files missing — TTS will report 503"
fi
if compgen -G "$HF_HOME/hub/models--*faster-whisper*" >/dev/null; then
  ok "Whisper STT present in HF cache"
else
  warn "Whisper not downloaded yet — STT will report 503"
fi
echo
echo "Nothing was written outside $REPO_ROOT."
