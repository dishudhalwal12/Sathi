import type { BookingConfirmation, Language, Patient, VoiceStatus } from "@/lib/types";

export interface VoiceTransportHandlers {
  onStatus: (status: VoiceStatus) => void;
  onUserTranscript: (text: string, lang: Language) => void;
  /** Incremental assistant text; `text` is the full text so far. */
  onAssistantDelta: (text: string, lang: Language) => void;
  onAssistantMessage: (text: string, lang: Language) => void;
  onBookingConfirmed: (booking: BookingConfirmation) => void;
  onEmergency: (text: string, dial: string) => void;
  onError: (message: string) => void;
}

export interface VoiceTransportOptions {
  patient: Pick<Patient, "id" | "full_name" | "last_city">;
  city?: string | null;
}

/**
 * The single seam between the UI and the voice pipeline. Phase 1 ships
 * `MockVoiceTransport`; Phase 2 adds a WebSocket implementation with the exact
 * same contract (see `ServerVoiceFrame`), so `useVoiceCall` never changes.
 */
export interface VoiceTransport {
  readonly kind: "mock" | "websocket";
  connect: () => Promise<void>;
  sendText: (text: string) => void;
  sendAudio: (audio: Blob) => void;
  interrupt: () => void;
  close: () => void;
}
