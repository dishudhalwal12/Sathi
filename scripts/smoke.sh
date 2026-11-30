#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# End-to-end smoke test against a running Saathi API.
#
#   ./scripts/dev.sh --api-only &     # or: (cd apps/backend && uvicorn ...)
#   ./scripts/smoke.sh                # defaults to http://127.0.0.1:8000
#
# Exercises: health → config → TTS (real WAV) → STT round-trip → chat SSE → sessions.
# Exit code 0 = all good.
# ---------------------------------------------------------------------------
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"
# shellcheck source=dev-env.sh
source scripts/dev-env.sh

API="${API_URL:-http://127.0.0.1:8000}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0
ok() {
  printf '  \033[1;32m✓\033[0m %s\n' "$*"
  pass=$((pass + 1))
}
bad() {
  printf '  \033[1;31m✗\033[0m %s\n' "$*"
  fail=$((fail + 1))
}
step() { printf '\n\033[1;35m▸ %s\033[0m\n' "$*"; }

json() { .venv/bin/python -c "import json,sys;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1" 2>/dev/null; }

step "Health"
health=$(curl -fsS --max-time 20 "$API/api/health" 2>/dev/null)
if [ -n "$health" ]; then
  ok "GET /api/health → $(echo "$health" | json 'd["status"]')"
  echo "    models_ready=$(echo "$health" | json 'd.get("models_ready")') llm_configured=$(echo "$health" | json 'd.get("llm_configured")')"
else
  bad "GET /api/health (is the API running on $API?)"
  echo
  echo "Start it with:  ./scripts/dev.sh --api-only"
  exit 1
fi

step "Config + voices"
config=$(curl -fsS --max-time 20 "$API/api/config" 2>/dev/null)
[ -n "$config" ] && ok "GET /api/config" || bad "GET /api/config"
voices=$(curl -fsS --max-time 20 "$API/api/tts/voices" 2>/dev/null)
n_voices=$(echo "$voices" | json 'len(d.get("voices", []))')
[ "${n_voices:-0}" -gt 0 ] && ok "GET /api/tts/voices → $n_voices voices" || bad "GET /api/tts/voices"

step "TTS → WAV"
tts_code=$(curl -sS --max-time 120 -o "$TMP/reply.wav" -w '%{http_code}' \
  -X POST "$API/api/tts" -H 'content-type: application/json' \
  -d '{"text":"Namaste! Main Saathi hoon. Aap kaise hain?","voice":"hf_alpha","speed":1.0}')
if [ "$tts_code" = "200" ] && [ -s "$TMP/reply.wav" ]; then
  bytes=$(wc -c <"$TMP/reply.wav" | tr -d ' ')
  magic=$(head -c 4 "$TMP/reply.wav")
  if [ "$magic" = "RIFF" ] && [ "$bytes" -gt 10000 ]; then
    ok "POST /api/tts → $bytes-byte WAV"
  else
    bad "POST /api/tts → unexpected payload ($bytes bytes, magic=$magic)"
  fi
else
  bad "POST /api/tts → HTTP $tts_code"
fi

step "STT round-trip (WAV → transcript)"
if [ -s "$TMP/reply.wav" ]; then
  stt=$(curl -fsS --max-time 300 -X POST "$API/api/stt" -F "audio=@$TMP/reply.wav;type=audio/wav" 2>/dev/null)
  if [ -n "$stt" ]; then
    text=$(echo "$stt" | json 'd.get("text","")')
    lang=$(echo "$stt" | json 'd.get("language","?")')
    if [ -n "$text" ]; then
      ok "POST /api/stt → \"$text\" (lang=$lang)"
    else
      bad "POST /api/stt → empty transcript"
    fi
  else
    bad "POST /api/stt → request failed"
  fi
else
  bad "POST /api/stt skipped (no TTS audio)"
fi

step "Chat (SSE)"
sse=$(curl -sS -N --max-time 60 -X POST "$API/api/chat" \
  -H 'content-type: application/json' \
  -d '{"messages":[{"role":"user","content":"Namaste Saathi, kaise ho?"}]}' 2>/dev/null)
tokens=$(printf '%s' "$sse" | grep -c '"type": *"token"' || true)
done_evt=$(printf '%s' "$sse" | grep -c '"type": *"done"' || true)
if [ "${tokens:-0}" -gt 0 ] && [ "${done_evt:-0}" -gt 0 ]; then
  ok "POST /api/chat → $tokens token events + done"
elif [ "${tokens:-0}" -gt 0 ]; then
  ok "POST /api/chat → $tokens token events"
else
  bad "POST /api/chat → no SSE tokens"
fi

step "Sessions"
sid=$(curl -fsS --max-time 20 -X POST "$API/api/sessions" \
  -H 'content-type: application/json' -d '{"title":"smoke test"}' 2>/dev/null | json 'd.get("id","")')
if [ -n "$sid" ]; then
  ok "POST /api/sessions → $sid"
  count=$(curl -fsS --max-time 20 "$API/api/sessions" 2>/dev/null | json 'len(d if isinstance(d,list) else d.get("sessions",[]))')
  ok "GET /api/sessions → ${count:-?} session(s)"
  msgs=$(curl -fsS --max-time 20 "$API/api/sessions/$sid/messages" 2>/dev/null)
  [ -n "$msgs" ] && ok "GET /api/sessions/{id}/messages" || bad "GET /api/sessions/{id}/messages"
else
  bad "POST /api/sessions"
fi

printf '\n'
if [ "$fail" -eq 0 ]; then
  printf '\033[1;32m✓ Smoke test passed (%d checks)\033[0m\n' "$pass"
  exit 0
fi
printf '\033[1;31m✗ Smoke test failed: %d passed, %d failed\033[0m\n' "$pass" "$fail"
exit 1
