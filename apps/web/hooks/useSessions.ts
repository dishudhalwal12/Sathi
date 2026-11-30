"use client";

import { useCallback, useEffect, useState } from "react";

import { listSessions, type Session } from "@/lib/api";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export interface UseSessionsResult {
  sessions: Session[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  addOptimistic: (session: Session) => void;
}

/** Loads GET /api/sessions and keeps it refreshable (used by home + chat). */
export function useSessions(options: { enabled?: boolean } = {}): UseSessionsResult {
  const { enabled = true } = options;
  const online = useOnlineStatus();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    if (!online) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);

    listSessions(controller.signal)
      .then((data) => {
        if (cancelled) return;
        setSessions(data);
        setError(null);
      })
      .catch((caught) => {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Could not load conversations.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, online, nonce]);

  const addOptimistic = useCallback((session: Session) => {
    setSessions((current) => {
      if (current.some((item) => item.id === session.id)) return current;
      return [session, ...current];
    });
  }, []);

  return { sessions, loading, error, refresh, addOptimistic };
}
