import { isMockMode } from "@/lib/mode";
import { MockVoiceTransport } from "@/lib/voice/mock";
import { WebSocketVoiceTransport } from "@/lib/voice/websocket";
import type {
  VoiceTransport,
  VoiceTransportHandlers,
  VoiceTransportOptions,
} from "@/lib/voice/types";

export type {
  VoiceAudioChunk,
  VoiceConnectionState,
  VoiceTransport,
  VoiceTransportHandlers,
  VoiceTransportOptions,
} from "@/lib/voice/types";

/** Mock for zero-backend demos; real socket for the live clinic API. */
export function createVoiceTransport(
  options: VoiceTransportOptions,
  handlers: VoiceTransportHandlers,
): VoiceTransport {
  if (isMockMode()) return new MockVoiceTransport(options, handlers);
  return new WebSocketVoiceTransport(options, handlers);
}
