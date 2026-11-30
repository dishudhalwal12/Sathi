"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { BookingConfirmation, Language, Patient, VoiceStatus } from "@/lib/types";
import { ephemeralId } from "@/lib/utils";
import { createVoiceTransport, type VoiceTransport } from "@/lib/voice";

export type CallPhase = VoiceStatus | "connecting" | "ended" | "error";

export interface CallTurn {
  id: string;
  role: "user" | "assistant";
  text: string;
  lang: Language;
  at: number;
}

export interface StreamingTurn {
  text: string;
  lang: Language;
}

export interface VoiceCallState {
  phase: CallPhase;
  /** True once the transport is connected, between turns and during speech. */
  connected: boolean;
  turns: CallTurn[];
  streaming: StreamingTurn | null;
  booking: BookingConfirmation | null;
  emergency: { text: string; dial: string } | null;
  error: string | null;
}

const INITIAL: VoiceCallState = {
  phase: "idle",
  connected: false,
  turns: [],
  streaming: null,
  booking: null,
  emergency: null,
  error: null,
};

const ACTIVE_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>([
  "connecting",
  "listening",
  "thinking",
  "speaking",
]);

export interface UseVoiceCallResult extends VoiceCallState {
  isActive: boolean;
  start: (patient?: Patient | null) => Promise<boolean>;
  sendText: (text: string, target?: Patient | null) => Promise<void>;
  interrupt: () => void;
  endCall: () => void;
  reset: () => void;
  dismissEmergency: () => void;
}

/**
 * Owns one call: transport lifecycle, transcript turns, streaming text and the
 * booking/emergency results. Transport-agnostic — Phase 2 swaps the transport
 * implementation without touching this hook.
 */
export function useVoiceCall(patient: Patient | null): UseVoiceCallResult {
  const [state, setState] = useState<VoiceCallState>(INITIAL);
  const transportRef = useRef<VoiceTransport | null>(null);
  const patientRef = useRef<Patient | null>(patient);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);

  useEffect(() => {
    patientRef.current = patient;
    if (!patient) {
      transportRef.current?.close();
      transportRef.current = null;
      setState(INITIAL);
    }
  }, [patient]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      transportRef.current?.close();
      transportRef.current = null;
    };
  }, []);

  const start = useCallback(async (target?: Patient | null): Promise<boolean> => {
    const activePatient = target ?? patientRef.current;
    if (!activePatient) {
      setState((previous) => ({
        ...previous,
        phase: "error",
        error: "Create or choose a SAATHI ID before starting the call.",
      }));
      return false;
    }
    if (transportRef.current || startingRef.current) return true;
    startingRef.current = true;

    setState((previous) => ({
      ...previous,
      phase: "connecting",
      connected: false,
      error: null,
      booking: null,
      emergency: null,
    }));

    const appendTurn = (role: CallTurn["role"], text: string, lang: Language): void => {
      if (!mountedRef.current) return;
      setState((previous) => ({
        ...previous,
        turns: [
          ...previous.turns,
          { id: ephemeralId(), role, text, lang, at: Date.now() },
        ],
      }));
    };

    try {
      const transport = createVoiceTransport(
        { patient: activePatient, city: activePatient.last_city },
        {
          onStatus: (status: VoiceStatus) => {
            if (!mountedRef.current) return;
            setState((previous) => ({
              ...previous,
              phase: status,
              streaming: status === "idle" ? null : previous.streaming,
            }));
          },
          onUserTranscript: (text, lang) => {
            appendTurn("user", text, lang);
          },
          onAssistantDelta: (text, lang) => {
            if (!mountedRef.current) return;
            setState((previous) => ({ ...previous, streaming: { text, lang } }));
          },
          onAssistantMessage: (text, lang) => {
            appendTurn("assistant", text, lang);
            if (!mountedRef.current) return;
            setState((previous) => ({ ...previous, streaming: null }));
          },
          onBookingConfirmed: (booking) => {
            if (!mountedRef.current) return;
            setState((previous) => ({ ...previous, booking }));
          },
          onEmergency: (text, dial) => {
            if (!mountedRef.current) return;
            setState((previous) => ({ ...previous, emergency: { text, dial } }));
          },
          onError: (message) => {
            if (!mountedRef.current) return;
            setState((previous) => ({
              ...previous,
              phase: "error",
              connected: false,
              error: message,
            }));
          },
        },
      );

      transportRef.current = transport;
      await transport.connect();
      if (mountedRef.current) {
        setState((previous) => ({ ...previous, connected: true }));
      }
      return true;
    } catch (error) {
      transportRef.current?.close();
      transportRef.current = null;
      if (!mountedRef.current) return false;
      setState((previous) => ({
        ...previous,
        phase: "error",
        connected: false,
        error:
          error instanceof Error
            ? error.message
            : "Saathi could not start the call. Please try again.",
      }));
      return false;
    } finally {
      startingRef.current = false;
    }
  }, []);

  const sendText = useCallback(
    async (text: string, target?: Patient | null): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (!transportRef.current) {
        const started = await start(target);
        if (!started) return;
      }
      transportRef.current?.sendText(trimmed);
    },
    [start],
  );

  const interrupt = useCallback((): void => {
    transportRef.current?.interrupt();
    setState((previous) => ({ ...previous, phase: "idle", streaming: null }));
  }, []);

  const endCall = useCallback((): void => {
    transportRef.current?.close();
    transportRef.current = null;
    setState((previous) => ({ ...previous, phase: "ended", connected: false, streaming: null }));
  }, []);

  const reset = useCallback((): void => {
    transportRef.current?.close();
    transportRef.current = null;
    setState(INITIAL);
  }, []);

  const dismissEmergency = useCallback((): void => {
    setState((previous) => ({ ...previous, emergency: null }));
  }, []);

  return {
    ...state,
    isActive: ACTIVE_PHASES.has(state.phase),
    start,
    sendText,
    interrupt,
    endCall,
    reset,
    dismissEmergency,
  };
}
