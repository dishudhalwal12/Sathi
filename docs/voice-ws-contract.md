# Voice WebSocket contract (Person 1 ↔ Person 2)

**Status:** implemented client-side in Phase 2 (`lib/voice/websocket.ts`). The FastAPI
side is Person 1's `/ws/voice`.

The browser is deliberately tolerant: missing ticket endpoint → direct URL, missing
readiness flags → assume ready, WAV, MP3 or raw PCM chunks all decode. The one thing it
cannot invent is the frame protocol below.

## 1. Ticket

```
POST /api/patients/{patient_id}/voice-ticket
Content-Type: application/json
{ "city": "Jaipur" | null }

200 → { "ticket": "<opaque, short-lived>", "ws_url": "wss://…/ws/voice", "expires_at": "…" }
```

- `ws_url` is optional; when absent the client derives the socket from
  `NEXT_PUBLIC_WS_URL` (or the API host, `https → wss`).
- `404`, `405` and `501` are treated as “ticket endpoint not built yet” and the socket
  opens with the legacy `?patient_id=&city=` URL. Any other error is shown to the user.

## 2. Socket

```
WS /ws/voice?patient_id=<uuid>&city=<optional>&ticket=<ticket>
```

On an **unexpected drop** the client retries 5 times in ~5 s, fetches a fresh ticket and
reconnects with `resume=1`:

```
WS /ws/voice?patient_id=…&city=…&ticket=…&resume=1
```

**`resume=1` means: do not replay the greeting and do not reset the conversation.**
The client keeps the transcript locally; a re-greeting shows up as a duplicate bubble.

### Client → server

| Frame | When | Notes |
| --- | --- | --- |
| binary | after push-to-talk stops | One recorded WebM/Opus utterance. The server should treat each binary frame as one end-of-utterance turn. |
| `{"type":"text_input","text":"…"}` | text fallback | Same agent path as voice. |
| `{"type":"interrupt","turn_id":"…"}` | barge-in / second text | Cancel current TTS + agent output. Client already stopped playback and dropped in-flight audio. |
| `{"type":"end_call"}` | End call | Persist the transcript, close the session. |

### Server → client

| Frame | Notes |
| --- | --- |
| `{"type":"status","state":"listening\|transcribing\|thinking\|speaking\|idle"}` | Drives the orb. |
| `{"type":"user_transcript","turn_id":"…","text":"…","lang":"hi\|en\|hi-en"}` | No `assistant_message` should precede this for a voice turn. |
| `{"type":"assistant_delta","turn_id":"…","text":"…so far"}` | Cumulative text for the typing effect. |
| `{"type":"assistant_message","turn_id":"…","text":"…","lang":"…"}` | Final text. |
| `{"type":"audio_chunk","turn_id":"…","seq":1,"mime":"audio/pcm\|audio/wav\|audio/mpeg","final":false}` **followed immediately by one binary frame** | The client pairs the JSON header with the next binary frame, FIFO. `seq` starts at 1 per turn. |
| `{"type":"audio_end","turn_id":"…"}` | After the last binary frame for that turn. |
| `{"type":"booking_confirmed","turn_id":"…","booking":{…}}` | Renders the booking card. `booking` matches `BookingConfirmation` in `lib/types.ts`. |
| `{"type":"emergency","turn_id":"…","text":"…","dial":"108"}` | Renders the red 108 notice. |
| `{"type":"error","code":"…","message":"…"}` | Shown to the patient; keep the socket open when recoverable. |

## 3. Audio format and latency

- **Preferred:** raw PCM little-endian 16-bit mono 24 kHz, `mime:"audio/pcm"`. The player
  schedules chunks on one `AudioContext` for gapless sentences.
- **Also accepted:** `audio/wav` (per-sentence header is fine; the player decodes it),
  `audio/mpeg` (used by the Edge neural fallback), and any format `decodeAudioData`
  understands.
- Keep chunks ≤ ~180 characters / ≤ ~8 s. The first `audio_chunk` binary should arrive
  within ~3 s of the utterance ending — that is the TTFA the UI measures with `?debug=1`.
- `audio_chunk` may carry optional `sample_rate` and `channels`; defaults are 24000 / 1.

### Voice providers

`TTS_ENGINE=auto` prefers **Sarvam Bulbul V4 Flash** (`SARVAM_API_KEY`), then
**Microsoft Edge neural voices** (`en-IN-NeerjaNeural`, no key), then the bundled
**Kokoro** ONNX model. Sarvam is the production choice for Indian English/Hinglish;
Edge exists so a fresh checkout still has a natural voice without a key.

## 4. Health

`GET /api/health` should expose one of:

```json
{ "models_ready": { "stt": true, "tts": true } }
```

or flat `stt_ready` / `tts_ready` booleans. The UI degrades:

- `stt=false` → orb focuses the text box, “Voice input is unavailable — type below.”
- `tts=false` → voice input still works, “Voice replies are unavailable — Saathi will
  answer in text.”

Missing flags are treated as ready so a partially built backend never blocks the demo.

## 5. Client behaviour worth relying on

- Audio playback resumes on the first orb gesture (autoplay policy).
- Muting drops queued audio but keeps the transcript going.
- `/api/health` is read once at load; `?debug=1` shows `TTFA · connection · mic state`.
