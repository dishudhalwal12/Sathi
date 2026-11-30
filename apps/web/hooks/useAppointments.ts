"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getAppointments } from "@/lib/data";
import type { AppointmentsResponse } from "@/lib/types";

export interface UseAppointmentsResult {
  data: AppointmentsResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useAppointments(
  doctorId: string | null,
  date: string,
): UseAppointmentsResult {
  const [data, setData] = useState<AppointmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async (): Promise<void> => {
    if (!doctorId) return;
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const next = await getAppointments(doctorId, date);
      if (requestRef.current !== request) return;
      setData(next);
      setError(null);
    } catch (caught) {
      if (requestRef.current !== request) return;
      setError(caught instanceof Error ? caught.message : "Could not load appointments.");
    } finally {
      if (requestRef.current === request) setLoading(false);
    }
  }, [date, doctorId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, refresh: load };
}
