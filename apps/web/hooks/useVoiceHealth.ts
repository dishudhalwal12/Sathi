"use client";

import { useEffect, useState } from "react";

import { getHealth } from "@/lib/api";
import { isMockMode } from "@/lib/mode";
import type { HealthResponse } from "@/lib/types";

export interface VoiceHealth {
  /** STT unavailable → the orb cannot record; the text path still works. */
  sttReady: boolean;
  /** TTS unavailable → voice input still works, replies arrive as text only. */
  ttsReady: boolean;
  checked: boolean;
  error: string | null;
}

const ASSUMED_READY: VoiceHealth = {
  sttReady: true,
  ttsReady: true,
  checked: false,
  error: null,
};

function flag(explicit: boolean | undefined, nested: boolean | undefined, fallback: boolean): boolean {
  if (typeof explicit === "boolean") return explicit;
  if (typeof nested === "boolean") return nested;
  return fallback;
}

function interpret(health: HealthResponse): VoiceHealth {
  return {
    // When the backend does not expose readiness flags, assume ready so the
    // client is never the reason voice is blocked.
    sttReady: flag(health.stt_ready, health.models_ready?.stt, health.stt_model !== null),
    ttsReady: flag(health.tts_ready, health.models_ready?.tts, health.tts_engine !== null),
    checked: true,
    error: null,
  };
}

/**
 * Reads `/api/health` once so degraded boots (missing Whisper/Kokoro, P1-5 in
 * the v2 review) surface as a text-first UI instead of a broken orb.
 */
export function useVoiceHealth(): VoiceHealth {
  const [health, setHealth] = useState<VoiceHealth>(ASSUMED_READY);

  useEffect(() => {
    if (isMockMode()) {
      setHealth({ ...ASSUMED_READY, checked: true });
      return;
    }

    let cancelled = false;
    getHealth()
      .then((response) => {
        if (cancelled) return;
        setHealth(interpret(response));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // A missing/erroring health endpoint must not disable voice; the WS
        // connect error is the authoritative failure.
        setHealth({
          ...ASSUMED_READY,
          checked: true,
          error: error instanceof Error ? error.message : "Health check failed.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return health;
}
