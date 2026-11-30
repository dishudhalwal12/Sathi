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
| `{"type":"audio_start","format":"pcm16","sample_rate":16000,"channels":1}` | local VAD detected speech | Opens a streaming utterance. The server resets its PCM buffer. |
| binary | while the caller speaks | Mono little-endian PCM16 at the declared sample rate. Append; do not transcribe yet. |
| `{"type":"audio_commit"}` | local VAD heard ~650 ms of silence | Close the utterance: WAV-wrap the buffered PCM, transcribe, and run the turn. |
| `{"type":"audio_cancel"}` | barge-in before speech / reset | Drop the buffered PCM and stay idle. |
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
| `{"type":"audio_chunk","turn_id":"…","seq":1,"mime":"audio/pcm\|audio/wav\|audio/mpeg","final":false}` **followed immediately by one binary frame** | The client pairs the JSON header with the next binary frame, FIFO. `seq` starts at 1 per turn. MP3 fragments may be appended to a MediaSource as they arrive. |
| `{"type":"audio_segment_end","turn_id":"…"}` | After the fragments for one sentence/clip. | Finalizes non-MSE MP3 fallback buffers; MSE ignores it. |
| `{"type":"audio_end","turn_id":"…"}` | After the last binary frame for that turn. | Client calls `MediaSource.endOfStream()` and keeps the orb in "speaking" until playback drains. |
| `{"type":"booking_confirmed","turn_id":"…","booking":{…}}` | Renders the booking card. `booking` matches `BookingConfirmation` in `lib/types.ts`. |
| `{"type":"emergency","turn_id":"…","text":"…","dial":"108"}` | Renders the red 108 notice. |
| `{"type":"error","code":"…","message":"…"}` | Shown to the patient; keep the socket open when recoverable. |

## 3. Audio format and latency

- **Input:** PCM16 mono at 16 kHz (the browser may report 44.1/48 kHz; it sends the real
  rate in `audio_start`). The client never uploads a recorded file on the live path.
- **Preferred output:** `audio/mpeg` MP3 fragments from Edge. The browser appends them to
  a MediaSource `audio/mpeg` SourceBuffer, so time-to-first-audio is the first Edge
  fragment (~300–700 ms), not the whole sentence. Browsers without MSE buffer one
  `audio_segment_end` and decode it with Web Audio.
- **Also accepted:** `audio/wav` and `audio/pcm` (decoded/scheduled on one `AudioContext`
  for gapless sentences).
- The server synthesizes sentence-by-sentence while the LLM is still streaming. The first
  chunk is intentionally a short clause, not a whole paragraph.
- The first `audio_chunk` binary should arrive as soon as the first clause is rendered.
  `?debug=1` shows the measured TTFA (`utterance commit → first audio byte`).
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

- The call is hands-free after the first gesture: the mic is opened once, local VAD starts
  a turn, ~650 ms of silence commits it, and listening re-arms after playback drains.
- Talking over Saathi sends `interrupt` and starts a new utterance immediately; the server
  cancels the in-flight turn and TTS worker.
- Audio playback resumes on the first orb/login gesture (autoplay policy).
- Muting drops queued audio but keeps the transcript going.
- `/api/health` is read once at load; `?debug=1` shows `TTFA · connection · mic state`.
