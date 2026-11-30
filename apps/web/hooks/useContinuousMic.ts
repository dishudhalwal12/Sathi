"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicMode = "pause" | "listen" | "barge";
export type UtteranceEndReason = "silence" | "manual" | "max";

export interface ContinuousMicCallbacks {
  onUtteranceStart: () => void;
  onUtteranceEnd: (reason: UtteranceEndReason) => void;
  /** Mono little-endian PCM16 at the reported sample rate. */
  onFrame: (pcm: ArrayBuffer) => void;
  onError: (message: string) => void;
}

export interface UseContinuousMicResult {
  state: "idle" | "requesting" | "active" | "error";
  level: number;
  sampleRate: number;
  utteranceMs: number;
  error: string | null;
  isSupported: boolean;
  start: () => Promise<boolean>;
  stop: () => void;
  setMode: (mode: MicMode) => void;
  commit: () => void;
  cancel: () => void;
  isCapturing: () => boolean;
}

const TARGET_SAMPLE_RATE = 16_000;
const SILENCE_MS = 650;
const MAX_UTTERANCE_MS = 28_000;
const PRE_ROLL_FRAMES = 4;
const NORMAL_MIN_RMS = 0.016;
const BARGE_MIN_RMS = 0.055;

function friendlyMicError(error: unknown): string {
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Microphone access was blocked. Allow it from your browser's site settings and try again.";
      case "NotFoundError":
      case "OverconstrainedError":
        return "No microphone was found on this device.";
      case "NotReadableError":
        return "Your microphone is busy in another app. Close it and try again.";
      default:
        break;
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "The microphone could not be started.";
}

function toPcm16(samples: Float32Array): Int16Array {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i] ?? 0));
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  return pcm;
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

/**
 * One long-lived microphone stream with a local endpointer.
 *
 * The browser keeps the mic open for the whole call, so a turn needs no button:
 * speech is detected from RMS above an adaptive noise floor, audio is streamed
 * as PCM16, and 650 ms of trailing silence commits the utterance. In `barge`
 * mode (while Saathi is speaking) the threshold is higher and needs a longer
 * onset, so speaker echo does not cut the assistant off accidentally.
 */
export function useContinuousMic(callbacks: ContinuousMicCallbacks): UseContinuousMicResult {
  const [state, setState] = useState<UseContinuousMicResult["state"]>("idle");
  const [level, setLevel] = useState(0);
  const [sampleRate, setSampleRate] = useState(TARGET_SAMPLE_RATE);
  const [utteranceMs, setUtteranceMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isSupported, setIsSupported] = useState(false);

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const modeRef = useRef<MicMode>("pause");
  const contextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sinkRef = useRef<GainNode | null>(null);
  const activeRef = useRef(false);

  const inUtteranceRef = useRef(false);
  const startedAtRef = useRef(0);
  const lastVoiceAtRef = useRef(0);
  const candidateFramesRef = useRef(0);
  const thresholdRef = useRef(NORMAL_MIN_RMS);
  const noiseFloorRef = useRef(0.004);
  const preRollRef = useRef<Int16Array[]>([]);
  const lastLevelPaintRef = useRef(0);
  const bargeNotBeforeRef = useRef(0);

  useEffect(() => {
    const supported =
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof window.AudioContext !== "undefined";
    setIsSupported(supported);
  }, []);

  const release = useCallback(() => {
    activeRef.current = false;
    inUtteranceRef.current = false;
    preRollRef.current = [];
    candidateFramesRef.current = 0;

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        /* ignore */
      }
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        /* ignore */
      }
      sourceRef.current = null;
    }
    if (sinkRef.current) {
      try {
        sinkRef.current.disconnect();
      } catch {
        /* ignore */
      }
      sinkRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (contextRef.current) {
      void contextRef.current.close().catch(() => undefined);
      contextRef.current = null;
    }
    setLevel(0);
  }, []);

  useEffect(() => () => release(), [release]);

  const endUtterance = useCallback((reason: UtteranceEndReason) => {
    if (!inUtteranceRef.current) return;
    inUtteranceRef.current = false;
    candidateFramesRef.current = 0;
    setUtteranceMs(Math.max(0, Math.round(performance.now() - startedAtRef.current)));
    callbacksRef.current.onUtteranceEnd(reason);
  }, []);

  const cancel = useCallback(() => {
    inUtteranceRef.current = false;
    candidateFramesRef.current = 0;
    preRollRef.current = [];
    setUtteranceMs(0);
  }, []);

  const commit = useCallback(() => {
    endUtterance("manual");
  }, [endUtterance]);

  const start = useCallback(async (): Promise<boolean> => {
    if (activeRef.current) return true;
    setState("requesting");
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtor: typeof AudioContext =
        window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext!;
      if (!AudioCtor) throw new Error("This browser does not support live audio capture.");

      let context: AudioContext;
      try {
        context = new AudioCtor({ sampleRate: TARGET_SAMPLE_RATE, latencyHint: "interactive" });
      } catch {
        context = new AudioCtor({ latencyHint: "interactive" });
      }
      contextRef.current = context;
      setSampleRate(context.sampleRate);
      if (context.state === "suspended") await context.resume().catch(() => undefined);

      const source = context.createMediaStreamSource(stream);
      sourceRef.current = source;
      const processor = context.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;
      // Keep the graph alive without echoing the mic back to the speakers.
      const sink = context.createGain();
      sink.gain.value = 0;
      sinkRef.current = sink;
      source.connect(processor);
      processor.connect(sink);
      sink.connect(context.destination);

      processor.onaudioprocess = (event: AudioProcessingEvent): void => {
        if (!activeRef.current) return;
        const input = event.inputBuffer.getChannelData(0);
        const frameRms = rms(input);
        const pcm = toPcm16(input);
        const now = performance.now();
        const mode = modeRef.current;

        if (now - lastLevelPaintRef.current > 90) {
          lastLevelPaintRef.current = now;
          setLevel(Math.min(1, frameRms * 9));
        }

        if (!inUtteranceRef.current) {
          if (mode === "pause") {
            preRollRef.current = [];
            candidateFramesRef.current = 0;
            return;
          }

          const threshold =
            mode === "barge"
              ? Math.max(BARGE_MIN_RMS, noiseFloorRef.current * 6)
              : Math.max(NORMAL_MIN_RMS, noiseFloorRef.current * 3.5);
          thresholdRef.current = threshold;

          // Give the echo canceller ~450 ms to settle before letting speaker
          // output count as a barge-in.
          if (mode === "barge" && now < bargeNotBeforeRef.current) {
            candidateFramesRef.current = 0;
            return;
          }

          if (frameRms > threshold) {
            candidateFramesRef.current += 1;
            const needed = mode === "barge" ? 4 : 2;
            if (candidateFramesRef.current >= needed) {
              inUtteranceRef.current = true;
              startedAtRef.current = now;
              lastVoiceAtRef.current = now;
              candidateFramesRef.current = 0;
              callbacksRef.current.onUtteranceStart();
              for (const buffered of preRollRef.current) {
                callbacksRef.current.onFrame(buffered.slice().buffer);
              }
              preRollRef.current = [];
              callbacksRef.current.onFrame(pcm.slice().buffer);
              return;
            }
          } else {
            candidateFramesRef.current = 0;
            if (mode !== "barge" && frameRms < noiseFloorRef.current + 0.01) {
              noiseFloorRef.current = noiseFloorRef.current * 0.98 + frameRms * 0.02;
            }
          }

          // During barge-in the buffer would mostly be speaker echo; keep the
          // pre-roll only for normal listening so the first syllable is intact.
          if (mode === "listen") {
            preRollRef.current.push(pcm);
            if (preRollRef.current.length > PRE_ROLL_FRAMES) preRollRef.current.shift();
          }
          return;
        }

        callbacksRef.current.onFrame(pcm.slice().buffer);
        if (frameRms > thresholdRef.current * 0.65) lastVoiceAtRef.current = now;

        const silentFor = now - lastVoiceAtRef.current;
        if (silentFor >= SILENCE_MS) {
          endUtterance("silence");
        } else if (now - startedAtRef.current >= MAX_UTTERANCE_MS) {
          endUtterance("max");
        }
      };

      activeRef.current = true;
      setState("active");
      return true;
    } catch (caught) {
      release();
      setState("error");
      const message = friendlyMicError(caught);
      setError(message);
      callbacksRef.current.onError(message);
      return false;
    }
  }, [endUtterance, release]);

  const stop = useCallback(() => {
    if (inUtteranceRef.current) endUtterance("manual");
    release();
    setState("idle");
    setUtteranceMs(0);
    setError(null);
  }, [endUtterance, release]);

  const setMode = useCallback(
    (mode: MicMode) => {
      if (modeRef.current === mode) return;
      modeRef.current = mode;
      candidateFramesRef.current = 0;
      if (mode === "barge") bargeNotBeforeRef.current = performance.now() + 450;
      if (!inUtteranceRef.current) preRollRef.current = [];
      if (mode === "pause" && inUtteranceRef.current) {
        endUtterance("manual");
      }
    },
    [endUtterance],
  );

  return {
    state,
    level,
    sampleRate,
    utteranceMs,
    error,
    isSupported,
    start,
    stop,
    setMode,
    commit,
    cancel,
    isCapturing: () => inUtteranceRef.current,
  };
}
