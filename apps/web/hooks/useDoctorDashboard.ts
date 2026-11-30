"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  callNextToken,
  getDoctorDashboard,
  updateDoctorAvailability,
} from "@/lib/data";
import type { AvailabilityPatch, Doctor, DoctorDashboard } from "@/lib/types";

const POLL_MS = 5_000;

export interface UseDoctorDashboardResult {
  data: DoctorDashboard | null;
  loading: boolean;
  refreshing: boolean;
  busy: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  callNext: () => Promise<DoctorDashboard | null>;
  saveAvailability: (patch: AvailabilityPatch) => Promise<Doctor | null>;
}

/**
 * Doctor dashboard data with a 5s poll (the PRD's "queue freshness" target).
 * `callNext` is explicit and optimistic-free: it waits for the server so a
 * double click cannot skip two patients.
 */
export function useDoctorDashboard(doctorId: string | null): UseDoctorDashboardResult {
  const [data, setData] = useState<DoctorDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mutationRef = useRef(0);
  const busyRef = useRef(false);

  const load = useCallback(
    async (silent: boolean): Promise<void> => {
      if (!doctorId || inFlight.current) return;
      inFlight.current = true;
      const mutation = mutationRef.current;
      if (silent) setRefreshing(true);
      try {
        const next = await getDoctorDashboard(doctorId);
        if (mutation !== mutationRef.current) return;
        setData(next);
        setError(null);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not load the clinic dashboard.");
      } finally {
        inFlight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [doctorId],
  );

  useEffect(() => {
    setData(null);
    setLoading(true);
    setError(null);

    if (!doctorId) {
      setLoading(false);
      return;
    }

    void load(false);
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void load(true);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [doctorId, load]);

  const refresh = useCallback(async (): Promise<void> => {
    await load(true);
  }, [load]);

  const callNext = useCallback(async (): Promise<DoctorDashboard | null> => {
    if (!doctorId || busyRef.current) return null;
    busyRef.current = true;
    mutationRef.current += 1;
    setBusy(true);
    try {
      const next = await callNextToken(doctorId);
      setData(next);
      setError(null);
      return next;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not call the next patient.");
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [doctorId]);

  const saveAvailability = useCallback(
    async (patch: AvailabilityPatch): Promise<Doctor | null> => {
      if (!doctorId || busyRef.current) return null;
      busyRef.current = true;
      mutationRef.current += 1;
      setBusy(true);
      try {
        const doctor = await updateDoctorAvailability(doctorId, patch);
        setData((previous) => (previous ? { ...previous, doctor } : previous));
        setError(null);
        return doctor;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not save clinic settings.");
        return null;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [doctorId],
  );

  return {
    data,
    loading,
    refreshing,
    busy,
    error,
    refresh,
    callNext,
    saveAvailability,
  };
}
