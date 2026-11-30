"use client";

import { useCallback, useEffect, useState } from "react";

import { getHealth, type HealthResponse } from "@/lib/api";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export type HealthState = "loading" | "online" | "degraded" | "offline";

export interface UseHealthResult {
  health: HealthResponse | null;
  state: HealthState;
  error: string | null;
  lastCheckedAt: number | null;
  refresh: () => void;
}

const DEFAULT_POLL_MS = 20_000;

/**
 * Polls GET /api/health. Never throws: when the backend is down (or the device
 * is offline) the state degrades to "offline" and the UI stays usable.
 */
export function useHealth(options: { pollMs?: number; enabled?: boolean } = {}): UseHealthResult {
  const { pollMs = DEFAULT_POLL_MS, enabled = true } = options;
  const online = useOnlineStatus();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;

    if (!online) {
      setHealth(null);
      setError("You are offline.");
      setLoading(false);
      setLastCheckedAt(Date.now());
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);

    const run = async (): Promise<void> => {
      try {
        const data = await getHealth(controller.signal);
        if (cancelled) return;
        setHealth(data);
        setError(null);
      } catch (caught) {
        if (cancelled) return;
        setHealth(null);
        setError(caught instanceof Error ? caught.message : "Saathi's server is unreachable.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLastCheckedAt(Date.now());
        }
      }
    };

    void run();
    const interval = window.setInterval(() => void run(), pollMs);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [enabled, online, pollMs, nonce]);

  let state: HealthState;
  if (!online) {
    state = "offline";
  } else if (health) {
    const ready = health.models_ready?.stt !== false && health.models_ready?.tts !== false;
    const healthyStatus = health.status === "ok" || health.status === "healthy";
    state = ready && healthyStatus ? "online" : "degraded";
  } else {
    state = loading ? "loading" : "offline";
  }

  return { health, state, error, lastCheckedAt, refresh };
}
