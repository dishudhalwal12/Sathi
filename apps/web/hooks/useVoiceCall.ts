"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useContinuousMic, type MicMode } from "@/hooks/useContinuousMic";
import { VoiceAudioPlayer } from "@/lib/audio/player";
import type { BookingConfirmation, Language, Patient, VoiceStatus } from "@/lib/types";
import { ephemeralId } from "@/lib/utils";
import { createVoiceTransport, type VoiceTransport } from "@/lib/voice";
import type { VoiceConnectionState } from "@/lib/voice/types";

export type CallPhase = VoiceStatus | "connecting" | "ended" | "error";
export type MicState = "idle" | "requesting" | "recording" | "processing" | "error";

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
  micState: MicState;
  micLevel: number;
  micDurationMs: number;
  micError: string | null;
  micSupported: boolean;
  /** True while the local endpointer is capturing a user utterance. */
  capturing: boolean;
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
 * Owns one call: transport lifecycle, continuous microphone + endpointer,
 * gapless audio playback, transcript turns, booking/emergency results and
 * latency telemetry. Works identically against the mock and live transport.
 *
 * The microphone is opened once for the call and never needs another tap: VAD
 * starts a turn, 650 ms of silence commits it, and the mic is re-armed as soon
 * as Saathi stops speaking. Speaking over the reply cancels the old turn.
 */
export function useVoiceCall(
  patient: Patient | null,
  options: UseVoiceCallOptions = {},
): UseVoiceCallResult {
  const [state, setState] = useState<VoiceCallState>(INITIAL);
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
  const pendingIdleRef = useRef(false);
  const sampleRateRef = useRef(16_000);
  const capturingRef = useRef(false);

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

  const onUtteranceStart = useCallback((): void => {
    const transport = transportRef.current;
    if (!transport) return;

    pendingIdleRef.current = false;
    clearTranscribeTimer();
    capturingRef.current = true;

    const phase = stateRef.current.phase;
    if (
      phase === "speaking" ||
      phase === "thinking" ||
      phase === "transcribing"
    ) {
      playerRef.current?.clear();
      transport.interrupt();
    }

    turnStartedAtRef.current = performance.now();
    latencyMeasuredRef.current = false;
    setState((previous) => ({
      ...previous,
      phase: "listening",
      streaming: null,
      error: null,
    }));
    transport.startUtterance(sampleRateRef.current);
  }, [clearTranscribeTimer]);

  const onUtteranceEnd = useCallback(
    (_reason: "silence" | "manual" | "max"): void => {
      capturingRef.current = false;
      const transport = transportRef.current;
      if (!transport) return;

      turnStartedAtRef.current = performance.now();
      latencyMeasuredRef.current = false;
      setState((previous) => ({
        ...previous,
        phase: "transcribing",
        streaming: null,
        error: null,
      }));
      transport.commitUtterance();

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
    },
    [clearTranscribeTimer],
  );

  const onFrame = useCallback((pcm: ArrayBuffer): void => {
    transportRef.current?.sendAudioFrame(pcm);
  }, []);

  const onMicError = useCallback((message: string): void => {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[saathi] microphone", message);
    }
  }, []);

  const mic = useContinuousMic({
    onUtteranceStart,
    onUtteranceEnd,
    onFrame,
    onError: onMicError,
  });
  const micRef = useRef(mic);
  micRef.current = mic;

  useEffect(() => {
    sampleRateRef.current = mic.sampleRate;
  }, [mic.sampleRate]);

  const interrupt = useCallback((): void => {
    clearTranscribeTimer();
    pendingIdleRef.current = false;
    capturingRef.current = false;
    micRef.current.cancel();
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

      pendingIdleRef.current = false;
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

      let micStarted = false;
      try {
        const transport = createVoiceTransport(
          { patient: activePatient, city: activePatient.last_city },
          {
            onStatus: (status: VoiceStatus) => {
              if (!mountedRef.current) return;
              if (status !== "transcribing") clearTranscribeTimer();
              if (status === "speaking") pendingIdleRef.current = false;

              if (status === "idle") {
                const player = playerRef.current;
                if (player?.isPlaying()) {
                  pendingIdleRef.current = true;
                  setState((previous) =>
                    previous.phase === "speaking"
                      ? previous
                      : { ...previous, phase: "idle", streaming: null },
                  );
                  void player.whenDrained().then(() => {
                    if (!mountedRef.current || !pendingIdleRef.current) return;
                    pendingIdleRef.current = false;
                    setState((previous) => ({
                      ...previous,
                      phase: "idle",
                      streaming: null,
                    }));
                  });
                  return;
                }
              }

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
            onAudioSegmentEnd: () => {
              playerRef.current?.endSegment();
            },
            onAudioEnd: () => {
              playerRef.current?.endSegment();
              playerRef.current?.finish();
              if (debugEnabled()) console.info("[saathi] audio_end");
            },
            onConnection: (connection) => {
              if (!mountedRef.current) return;
              setState((previous) => ({
                ...previous,
                connection,
                connected:
                  connection === "open"
                    ? true
                    : connection === "closed"
                      ? false
                      : previous.connected,
                reconnecting: connection === "reconnecting",
              }));
            },
            onError: (message) => {
              if (!mountedRef.current) return;
              clearTranscribeTimer();
              pendingIdleRef.current = false;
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

        // Permission and the audio graph are opened before the socket handshake
        // so the first turn needs no extra click and no autoplay surprise.
        if (transport.kind === "websocket") {
          micStarted = await mic.start();
          sampleRateRef.current = mic.sampleRate;
        }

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
        if (micStarted) mic.stop();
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
    [appendTurn, clearTranscribeTimer, getPlayer, mic],
  );

  useEffect(() => {
    patientRef.current = patient;
    if (!patient) {
      transportRef.current?.close();
      transportRef.current = null;
      playerRef.current?.close();
      playerRef.current = null;
      micRef.current.stop();
      clearTranscribeTimer();
      pendingIdleRef.current = false;
      capturingRef.current = false;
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
      micRef.current.stop();
      if (transcribeTimerRef.current !== null) {
        window.clearTimeout(transcribeTimerRef.current);
      }
    };
  }, []);

  const sendText = useCallback(
    async (text: string, target?: Patient | null): Promise<void> => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (micRef.current.isCapturing()) {
        micRef.current.cancel();
        transportRef.current?.cancelUtterance();
      }
      capturingRef.current = false;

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

      pendingIdleRef.current = false;
      turnStartedAtRef.current = performance.now();
      latencyMeasuredRef.current = false;
      clearTranscribeTimer();
      setState((previous) => ({
        ...previous,
        phase: "thinking",
        streaming: null,
        error: null,
      }));
      transportRef.current?.sendText(trimmed);
    },
    [clearTranscribeTimer, interrupt, start],
  );

  const startListening = useCallback(async (): Promise<void> => {
    if (!patientRef.current) return;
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

    const startedRecording = await mic.start();
    if (!mountedRef.current) return;
    if (!startedRecording) {
      setState((previous) => ({
        ...previous,
        phase: previous.connected ? "idle" : previous.phase,
      }));
      return;
    }

    mic.setMode("listen");
    setState((previous) => ({
      ...previous,
      phase: "listening",
      streaming: null,
      error: null,
    }));
  }, [getPlayer, interrupt, mic, start]);

  const stopListening = useCallback(async (): Promise<void> => {
    if (!mic.isCapturing()) {
      setState((previous) => ({
        ...previous,
        phase: previous.connected ? "idle" : previous.phase,
      }));
      return;
    }
    mic.commit();
  }, [mic]);

  const cancelListening = useCallback((): void => {
    mic.cancel();
    transportRef.current?.cancelUtterance();
    capturingRef.current = false;
    setState((previous) => ({
      ...previous,
      phase: previous.connected ? "idle" : previous.phase,
      streaming: null,
    }));
  }, [mic]);

  const endCall = useCallback((): void => {
    clearTranscribeTimer();
    pendingIdleRef.current = false;
    capturingRef.current = false;
    mic.stop();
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
  }, [clearTranscribeTimer, mic]);

  const reset = useCallback((): void => {
    clearTranscribeTimer();
    pendingIdleRef.current = false;
    capturingRef.current = false;
    mic.stop();
    playerRef.current?.clear();
    playerRef.current?.close();
    playerRef.current = null;
    transportRef.current?.close();
    transportRef.current = null;
    setState(INITIAL);
  }, [clearTranscribeTimer, mic]);

  const dismissEmergency = useCallback((): void => {
    setState((previous) => ({ ...previous, emergency: null }));
  }, []);

  const micMode: MicMode = !state.connected
    ? "pause"
    : state.phase === "speaking"
      ? "barge"
      : state.phase === "idle" || state.phase === "listening"
        ? "listen"
        : "pause";

  useEffect(() => {
    mic.setMode(micMode);
  }, [mic, micMode]);

  return {
    ...state,
    isActive: ACTIVE_PHASES.has(state.phase),
    micState:
      mic.state === "active"
        ? mic.isCapturing()
          ? "recording"
          : "idle"
        : mic.state,
    micLevel: mic.level,
    micDurationMs: mic.utteranceMs,
    micError: mic.error,
    micSupported: mic.isSupported,
    capturing: capturingRef.current,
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
