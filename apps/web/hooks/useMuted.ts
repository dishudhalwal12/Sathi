"use client";

import { useCallback, useEffect, useState } from "react";

import { readStoredBool, STORAGE_KEYS, writeStoredBool } from "@/lib/storage";

export interface UseMutedResult {
  muted: boolean;
  hydrated: boolean;
  setMuted: (next: boolean) => void;
  toggleMuted: () => void;
}

/** Audio output preference. Persisted so a judge who mutes stays muted. */
export function useMuted(): UseMutedResult {
  const [muted, setMutedState] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setMutedState(readStoredBool(STORAGE_KEYS.muted, false));
    setHydrated(true);
  }, []);

  const setMuted = useCallback((next: boolean): void => {
    setMutedState(next);
    writeStoredBool(STORAGE_KEYS.muted, next);
  }, []);

  const toggleMuted = useCallback((): void => {
    setMutedState((previous) => {
      const next = !previous;
      writeStoredBool(STORAGE_KEYS.muted, next);
      return next;
    });
  }, []);

  return { muted, hydrated, setMuted, toggleMuted };
}
