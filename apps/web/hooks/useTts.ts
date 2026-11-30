"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { synthesize } from "@/lib/api";

export interface TtsOptions {
  voice?: string;
  speed?: number;
}

export interface UseTtsResult {
  /** Id of the message currently being spoken (or null). */
  speakingId: string | null;
  /** Id of the message whose audio is being fetched/decoded. */
  loadingId: string | null;
  error: string | null;
  /** Fetch + play `text`; calling again with the same id stops playback. */
  toggle: (id: string, text: string, options?: TtsOptions) => Promise<void>;
  stop: () => void;
}

/**
 * Text-to-speech playback through POST /api/tts. Fetches an audio blob and
 * plays it with a single reused <audio> element, so only one reply speaks.
 */
export function useTts(): UseTtsResult {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;

    const audio = audioRef.current;
    audioRef.current = null;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.src = "";
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setSpeakingId(null);
    setLoadingId(null);
  }, []);

  const toggle = useCallback(
    async (id: string, text: string, options: TtsOptions = {}) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const wasSpeaking = speakingId === id;
      stop();
      if (wasSpeaking) return;

      setError(null);
      setLoadingId(id);
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const blob = await synthesize(trimmed, {
          voice: options.voice,
          speed: options.speed,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const audio = new Audio(url);
        audio.preload = "auto";
        audioRef.current = audio;
        audio.onended = () => {
          setSpeakingId(null);
          if (urlRef.current === url) {
            URL.revokeObjectURL(url);
            urlRef.current = null;
          }
          audioRef.current = null;
        };
        audio.onerror = () => {
          setSpeakingId(null);
          setLoadingId(null);
          setError("Could not play the synthesized voice.");
        };

        await audio.play();
        if (controller.signal.aborted) return;
        setLoadingId(null);
        setSpeakingId(id);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setLoadingId(null);
        setError(
          caught instanceof Error ? caught.message : "Saathi could not synthesize this reply.",
        );
      }
    },
    [speakingId, stop],
  );

  useEffect(() => stop, [stop]);

  return { speakingId, loadingId, error, toggle, stop };
}
