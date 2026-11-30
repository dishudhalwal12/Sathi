"use client";

import { useCallback, useEffect, useState } from "react";

import { readStoredJson, STORAGE_KEYS, writeStoredJson } from "@/lib/storage";
import type { Doctor } from "@/lib/types";

export interface UseDoctorSessionResult {
  doctor: Doctor | null;
  hydrated: boolean;
  setDoctor: (doctor: Doctor | null) => void;
  signOut: () => void;
}

function isDoctor(value: unknown): value is Doctor {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.full_name === "string" &&
    typeof record.clinic_name === "string" &&
    (record.booking_mode === "TOKEN" || record.booking_mode === "APPOINTMENT")
  );
}

/** Persisted doctor session for the dashboard (no password in this demo). */
export function useDoctorSession(): UseDoctorSessionResult {
  const [doctor, setDoctorState] = useState<Doctor | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStoredJson<unknown>(STORAGE_KEYS.doctor);
    if (isDoctor(stored)) setDoctorState(stored);
    setHydrated(true);
  }, []);

  const setDoctor = useCallback((next: Doctor | null): void => {
    setDoctorState(next);
    if (next) writeStoredJson(STORAGE_KEYS.doctor, next);
    else writeStoredJson(STORAGE_KEYS.doctor, null);
  }, []);

  const signOut = useCallback((): void => {
    setDoctor(null);
  }, [setDoctor]);

  return { doctor, hydrated, setDoctor, signOut };
}
