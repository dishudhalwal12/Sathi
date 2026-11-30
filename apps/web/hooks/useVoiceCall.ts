"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useRecorder } from "@/hooks/useRecorder";
import { VoiceAudioPlayer } from "@/lib/audio/player";
import type { BookingConfirmation, Language, Patient, VoiceStatus } from "@/lib/types";
import { ephemeralId } from "@/lib/utils";
import { createVoiceTransport, type VoiceTransport } from "@/lib/voice";
import type { VoiceConnectionState } from "@/lib/voice/types";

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
  /** Socket lifecycle; `connected` stays true while a reconnect is in flight. */
  connection: VoiceConnectionState | "idle";
  connected: boolean;
  reconnecting: boolean;
  turns: CallTurn[];
  streaming: StreamingTurn | null;
  booking: BookingConfirmation | null;
  emergency: { text: string; dial: string } | null;
  error: string | null;
  /** Utterance end → first audio byte, in ms. Shown behind `?debug=1`. */
  lastLatencyMs: number | null;
}

const INITIAL: VoiceCallState = {
  phase: "idle",
  connection: "idle",
  connected: false,
  reconnecting: false,
  turns: [],
  streaming: null,
  booking: null,
  emergency: null,
  error: null,
  lastLatencyMs: null,
};

const ACTIVE_PHASES: ReadonlySet<CallPhase> = new Set<CallPhase>([
  "connecting",
  "listening",
  "transcribing",
  "thinking",
  "speaking",
]);

const STT_TIMEOUT_MS = 15_000;

function debugEnabled(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("debug");
}

export interface UseVoiceCallOptions {
  muted?: boolean;
}

export interface UseVoiceCallResult extends VoiceCallState {
  isActive: boolean;
  micState: ReturnType<typeof useRecorder>["state"];
  micLevel: number;
  micDurationMs: number;
  micError: string | null;
  micSupported: boolean;
  start: (patient?: Patient | null) => Promise<boolean>;
  sendText: (text: string, target?: Patient | null) => Promise<void>;
  startListening: () => Promise<void>;
  stopListening: () => Promise<void>;
  cancelListening: () => void;
  interrupt: () => void;
  endCall: () => void;
  reset: () => void;
  dismissEmergency: () => void;
}

/**
 * Owns one call: transport lifecycle, microphone push-to-talk, gapless audio
 * playback, transcript turns, booking/emergency results and latency telemetry.
 * Works identically against the mock and the live WebSocket transport.
 */
export function useVoiceCall(
  patient: Patient | null,
  options: UseVoiceCallOptions = {},
): UseVoiceCallResult {
  const [state, setState] = useState<VoiceCallState>(INITIAL);
  const recorder = useRecorder();
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;

  const transportRef = useRef<VoiceTransport | null>(null);
  const patientRef = useRef<Patient | null>(patient);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const stateRef = useRef(state);
  const mutedRef = useRef(Boolean(options.muted));
  const playerRef = useRef<VoiceAudioPlayer | null>(null);
  const turnStartedAtRef = useRef<number | null>(null);
  const latencyMeasuredRef = useRef(false);
  const transcribeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    mutedRef.current = Boolean(options.muted);
    playerRef.current?.setMuted(mutedRef.current);
  }, [options.muted]);

  const getPlayer = useCallback((): VoiceAudioPlayer => {
    if (!playerRef.current) {
      const player = new VoiceAudioPlayer();
      player.setMuted(mutedRef.current);
      playerRef.current = player;
    }
    return playerRef.current;
  }, []);

  const clearTranscribeTimer = useCallback((): void => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
      transcribeTimerRef.current = null;
    }
  }, []);

  const appendTurn = useCallback(
    (role: CallTurn["role"], text: string, lang: Language): void => {
      if (!mountedRef.current) return;
      setState((previous) => ({
        ...previous,
        turns: [
          ...previous.turns,
          { id: ephemeralId(), role, text, lang, at: Date.now() },
        ],
      }));
    },
    [],
  );

  useEffect(() => {
    patientRef.current = patient;
    if (!patient) {
      transportRef.current?.close();
      transportRef.current = null;
      playerRef.current?.close();
      playerRef.current = null;
      recorderRef.current.cancel();
      clearTranscribeTimer();
      setState(INITIAL);
    }
  }, [patient, clearTranscribeTimer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      transportRef.current?.close();
      transportRef.current = null;
      playerRef.current?.close();
      playerRef.current = null;
      if (transcribeTimerRef.current !== null) {
        window.clearTimeout(transcribeTimerRef.current);
      }
    };
  }, []);

  const interrupt = useCallback((): void => {
    clearTranscribeTimer();
    playerRef.current?.clear();
    transportRef.current?.interrupt();
    setState((previous) => ({
      ...previous,
      phase: previous.connected ? "idle" : previous.phase,
      streaming: null,
    }));
  }, [clearTranscribeTimer]);

  const start = useCallback(
    async (target?: Patient | null): Promise<boolean> => {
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

      turnStartedAtRef.current = performance.now();
      latencyMeasuredRef.current = false;

      setState((previous) => ({
        ...previous,
        phase: "connecting",
        connection: "connecting",
        connected: false,
        reconnecting: false,
        error: null,
        booking: null,
        emergency: null,
        lastLatencyMs: null,
      }));

      void getPlayer()
        .resume()
        .catch(() => undefined);

      try {
        const transport = createVoiceTransport(
          { patient: activePatient, city: activePatient.last_city },
          {
            onStatus: (status: VoiceStatus) => {
              if (!mountedRef.current) return;
              if (status !== "transcribing") clearTranscribeTimer();
              setState((previous) => ({
                ...previous,
                phase: status,
                streaming: status === "idle" ? null : previous.streaming,
              }));
            },
            onUserTranscript: (text, lang) => {
              clearTranscribeTimer();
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
            onAudioChunk: (chunk) => {
              if (!mountedRef.current) return;
              const startedAt = turnStartedAtRef.current;
              if (startedAt !== null && !latencyMeasuredRef.current) {
                latencyMeasuredRef.current = true;
                const latency = Math.max(0, Math.round(performance.now() - startedAt));
                setState((previous) => ({ ...previous, lastLatencyMs: latency }));
                if (debugEnabled()) console.info(`[saathi] first audio byte ${latency}ms`);
              }
              void getPlayer()
                .enqueue(chunk)
                .catch((error: unknown) => {
                  if (process.env.NODE_ENV !== "production") {
                    console.warn("[saathi] audio chunk dropped", error);
                  }
                });
            },
            onAudioEnd: () => {
              if (debugEnabled()) console.info("[saathi] audio_end");
            },
            onConnection: (connection) => {
              if (!mountedRef.current) return;
              setState((previous) => ({
                ...previous,
                connection,
                connected: connection === "open" ? true : connection === "closed" ? false : previous.connected,
                reconnecting: connection === "reconnecting",
              }));
            },
            onError: (message) => {
              if (!mountedRef.current) return;
              clearTranscribeTimer();
              setState((previous) => ({
                ...previous,
                phase: "error",
                connected: false,
                reconnecting: false,
                streaming: null,
                error: message,
              }));
            },
          },
        );

        transportRef.current = transport;
        await transport.connect();
        clearTranscribeTimer();
        if (mountedRef.current) {
          setState((previous) => ({
            ...previous,
            connected: true,
            connection: "open",
            reconnecting: false,
          }));
        }
        return true;
      } catch (error) {
        transportRef.current?.close();
        transportRef.current = null;
        if (!mountedRef.current) return false;
        setState((previous) => ({
          ...previous,
          phase: "error",
          connection: "closed",
          connected: false,
          reconnecting: false,
          error:
            error instanceof Error
              ? error.message
              : "Saathi could not start the call. Please try again.",
        }));
        return false;
      } finally {
        startingRef.current = false;
      }
    },
    [appendTurn, clearTranscribeTimer, getPlayer],
  );

  const sendText = useCallback(
    async (text: string, target?: Patient | null): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (recorder.state === "recording" || recorder.state === "requesting") {
        recorder.cancel();
      }

      if (
        stateRef.current.phase === "speaking" ||
        stateRef.current.phase === "thinking" ||
        stateRef.current.phase === "transcribing"
      ) {
        interrupt();
      }

      // A dead socket (give-up, server error) must not swallow the text box.
      if (stateRef.current.phase === "error") {
        transportRef.current?.close();
        transportRef.current = null;
      }

      if (!transportRef.current) {
        const started = await start(target);
        if (!started) return;
      }

      turnStartedAtRef.current = performance.now();
      latencyMeasuredRef.current = false;
      clearTranscribeTimer();
      setState((previous) => ({ ...previous, streaming: null, error: null }));
      transportRef.current?.sendText(trimmed);
    },
    [clearTranscribeTimer, interrupt, recorder, start],
  );

  const startListening = useCallback(async (): Promise<void> => {
    if (!patientRef.current) return;
    if (recorder.state === "recording" || recorder.state === "requesting") return;

    if (!transportRef.current) {
      const started = await start();
      if (!started) return;
    }

    if (
      stateRef.current.phase === "speaking" ||
      stateRef.current.phase === "thinking" ||
      stateRef.current.phase === "transcribing"
    ) {
      interrupt();
    }

    try {
      await getPlayer().resume();
    } catch {
      /* playback may be unsupported; recording still works */
    }

    const startedRecording = await recorder.start();
    if (!mountedRef.current) return;
    if (!startedRecording) {
      setState((previous) => ({
        ...previous,
        phase: previous.connected ? "idle" : previous.phase,
      }));
      return;
    }

    setState((previous) => ({
      ...previous,
      phase: "listening",
      streaming: null,
      error: null,
    }));
  }, [getPlayer, interrupt, recorder, start]);

  const stopListening = useCallback(async (): Promise<void> => {
    if (recorder.state !== "recording") return;

    const blob = await recorder.stop();
    if (!mountedRef.current) return;
    if (!blob) {
      setState((previous) => ({ ...previous, phase: previous.connected ? "idle" : previous.phase }));
      return;
    }

    const transport = transportRef.current;
    if (!transport) {
      setState((previous) => ({
        ...previous,
        phase: "error",
        error: "The call is not connected. Tap Ask to reconnect, or type instead.",
      }));
      return;
    }

    turnStartedAtRef.current = performance.now();
    latencyMeasuredRef.current = false;
    setState((previous) => ({ ...previous, phase: "transcribing", streaming: null, error: null }));
    transport.sendAudio(blob);

    clearTranscribeTimer();
    transcribeTimerRef.current = window.setTimeout(() => {
      transcribeTimerRef.current = null;
      if (!mountedRef.current) return;
      setState((previous) =>
        previous.phase === "transcribing"
          ? {
              ...previous,
              phase: "error",
              error:
                "Saathi could not transcribe that. Check the backend's STT model, or type your question instead.",
            }
          : previous,
      );
    }, STT_TIMEOUT_MS);
  }, [clearTranscribeTimer, recorder]);

  const cancelListening = useCallback((): void => {
    recorder.cancel();
    setState((previous) => ({
      ...previous,
      phase: previous.connected ? "idle" : previous.phase,
      streaming: null,
    }));
  }, [recorder]);

  const endCall = useCallback((): void => {
    clearTranscribeTimer();
    recorder.cancel();
    playerRef.current?.clear();
    playerRef.current?.close();
    playerRef.current = null;
    transportRef.current?.close();
    transportRef.current = null;
    setState((previous) => ({
      ...previous,
      phase: "ended",
      connection: "closed",
      connected: false,
      reconnecting: false,
      streaming: null,
    }));
  }, [clearTranscribeTimer, recorder]);

  const reset = useCallback((): void => {
    clearTranscribeTimer();
    recorder.cancel();
    playerRef.current?.clear();
    playerRef.current?.close();
    playerRef.current = null;
    transportRef.current?.close();
    transportRef.current = null;
    setState(INITIAL);
  }, [clearTranscribeTimer, recorder]);

  const dismissEmergency = useCallback((): void => {
    setState((previous) => ({ ...previous, emergency: null }));
  }, []);

  return {
    ...state,
    isActive: ACTIVE_PHASES.has(state.phase),
    micState: recorder.state,
    micLevel: recorder.level,
    micDurationMs: recorder.durationMs,
    micError: recorder.error,
    micSupported: recorder.isSupported,
    start,
    sendText,
    startListening,
    stopListening,
    cancelListening,
    interrupt,
    endCall,
    reset,
    dismissEmergency,
  };
}
