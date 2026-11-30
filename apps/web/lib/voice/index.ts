import { ApiError } from "@/lib/api";
import { isMockMode } from "@/lib/mode";
import { MockVoiceTransport } from "@/lib/voice/mock";
import type { VoiceTransport, VoiceTransportHandlers, VoiceTransportOptions } from "@/lib/voice/types";

export type { VoiceTransport, VoiceTransportHandlers, VoiceTransportOptions };

/**
 * Transport factory. Phase 2 adds `WebSocketVoiceTransport` here; the hook and
 * every component stay untouched.
 */
export function createVoiceTransport(
  options: VoiceTransportOptions,
  handlers: VoiceTransportHandlers,
): VoiceTransport {
  if (isMockMode()) return new MockVoiceTransport(options, handlers);
  throw new ApiError(
    "The live voice pipeline is being wired in Phase 2. Add ?mock=1 to try the interface instantly.",
    501,
    "VOICE_TRANSPORT_NOT_READY",
  );
}
