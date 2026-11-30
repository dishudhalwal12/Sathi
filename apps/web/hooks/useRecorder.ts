"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type RecorderState = "idle" | "requesting" | "recording" | "processing" | "error";

export interface UseRecorderResult {
  state: RecorderState;
  error: string | null;
  durationMs: number;
  /** 0–1 microphone loudness, useful for the breathing mic animation. */
  level: number;
  isSupported: boolean;
  start: () => Promise<boolean>;
  stop: () => Promise<Blob | null>;
  cancel: () => void;
}

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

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
      case "AbortError":
        return "The microphone could not be started. Try again.";
      default:
        break;
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "The microphone could not be started.";
}

/**
 * MediaRecorder wrapper with permission handling, a duration ticker and a live
 * loudness level for the push-to-talk UI.
 */
export function useRecorder(): UseRecorderResult {
  const [state, setState] = useState<RecorderState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [isSupported, setIsSupported] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const frameRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const resolveStopRef = useRef<((blob: Blob | null) => void) | null>(null);

  useEffect(() => {
    const supported =
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function" &&
      typeof window.MediaRecorder !== "undefined";
    setIsSupported(supported);
  }, []);

  const releaseResources = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {
        /* ignore */
      }
      analyserRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setLevel(0);
  }, []);

  useEffect(() => () => releaseResources(), [releaseResources]);

  const start = useCallback(async (): Promise<boolean> => {
    if (state === "recording" || state === "requesting") return false;
    setError(null);
    setDurationMs(0);
    setState("requesting");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const mimeType = MIME_CANDIDATES.find((candidate) =>
        typeof MediaRecorder.isTypeSupported === "function"
          ? MediaRecorder.isTypeSupported(candidate)
          : false,
      );
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent): void => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = (): void => {
        setError("Recording stopped unexpectedly. Please try again.");
        setState("error");
        releaseResources();
      };
      recorder.onstop = (): void => {
        const blob =
          chunksRef.current.length > 0
            ? new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" })
            : null;
        chunksRef.current = [];
        recorderRef.current = null;
        releaseResources();
        setState("idle");
        const resolve = resolveStopRef.current;
        resolveStopRef.current = null;
        resolve?.(blob && blob.size > 0 ? blob : null);
      };

      // Live level meter (best effort — never blocks recording).
      try {
        const AudioCtor: typeof AudioContext | undefined =
          window.AudioContext ??
          (window as typeof window & { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtor) {
          const context = new AudioCtor();
          const source = context.createMediaStreamSource(stream);
          const analyser = context.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.75;
          source.connect(analyser);
          audioContextRef.current = context;
          analyserRef.current = analyser;
          const samples = new Uint8Array(analyser.frequencyBinCount);

          const loop = (): void => {
            const current = analyserRef.current;
            if (!current) return;
            current.getByteFrequencyData(samples);
            let sum = 0;
            for (let i = 0; i < samples.length; i += 1) sum += samples[i] ?? 0;
            const average = sum / samples.length / 255;
            setLevel(Math.min(1, average * 2.4));
            frameRef.current = requestAnimationFrame(loop);
          };
          loop();
        }
      } catch {
        /* level meter is decorative only */
      }

      recorder.start(200);
      startedAtRef.current = Date.now();
      tickRef.current = window.setInterval(
        () => setDurationMs(Date.now() - startedAtRef.current),
        100,
      );
      setState("recording");
      return true;
    } catch (caught) {
      releaseResources();
      recorderRef.current = null;
      setState("error");
      setError(friendlyMicError(caught));
      return false;
    }
  }, [state, releaseResources]);

  const stop = useCallback(async (): Promise<Blob | null> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      releaseResources();
      setState("idle");
      return null;
    }
    setState("processing");
    return new Promise<Blob | null>((resolve) => {
      resolveStopRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        resolveStopRef.current = null;
        releaseResources();
        setState("idle");
        resolve(null);
      }
    });
  }, [releaseResources]);

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    releaseResources();
    setDurationMs(0);
    setError(null);
    setState("idle");
    const resolve = resolveStopRef.current;
    resolveStopRef.current = null;
    resolve?.(null);
  }, [releaseResources]);

  return { state, error, durationMs, level, isSupported, start, stop, cancel };
}
