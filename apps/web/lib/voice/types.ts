import type { BookingConfirmation, Language, Patient, VoiceStatus } from "@/lib/types";

export type VoiceConnectionState = "connecting" | "open" | "reconnecting" | "closed";

export interface VoiceAudioChunk {
  data: ArrayBuffer;
  /** `audio/pcm` is raw little-endian 16-bit mono unless channels say otherwise. */
  mime: string;
  turnId: string;
  seq: number;
  final: boolean;
  textRef?: string;
  sampleRate?: number;
  channels?: number;
}

export interface VoiceTransportHandlers {
  onStatus: (status: VoiceStatus) => void;
  onUserTranscript: (text: string, lang: Language) => void;
  /** Incremental assistant text; `text` is the full text so far. */
  onAssistantDelta: (text: string, lang: Language) => void;
  onAssistantMessage: (text: string, lang: Language) => void;
  onBookingConfirmed: (booking: BookingConfirmation) => void;
  onEmergency: (text: string, dial: string) => void;
  onError: (message: string) => void;
  /** One decoded/encoded audio chunk; play it or drop it, never reorder. */
  onAudioChunk?: (chunk: VoiceAudioChunk) => void;
  /** One sentence (or one complete clip) finished; finalize a fallback buffer. */
  onAudioSegmentEnd?: (turnId: string) => void;
  onAudioEnd?: (turnId: string) => void;
  onConnection?: (state: VoiceConnectionState) => void;
}

export interface VoiceTransportOptions {
  patient: Pick<Patient, "id" | "full_name" | "last_city">;
  city?: string | null;
}

/**
 * The single seam between the UI and the voice pipeline: the deterministic mock
 * for zero-backend demos, and the live WebSocket transport for Person 1's
 * FastAPI pipeline.
 */
export interface VoiceTransport {
  readonly kind: "mock" | "websocket";
  connect: () => Promise<void>;
  sendText: (text: string) => void;
  /** Legacy one-shot recording (kept for older callers). */
  sendAudio: (audio: Blob) => void;
  /** Streaming microphone path: one utterance, then N PCM16 frames. */
  startUtterance: (sampleRate: number) => void;
  sendAudioFrame: (pcm: ArrayBuffer) => void;
  commitUtterance: () => void;
  cancelUtterance: () => void;
  interrupt: () => void;
  close: () => void;
}
