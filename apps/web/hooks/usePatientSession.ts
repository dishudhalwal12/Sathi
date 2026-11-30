"use client";

import { useCallback, useEffect, useState } from "react";

import { readStoredJson, STORAGE_KEYS, writeStoredJson } from "@/lib/storage";
import type { Patient } from "@/lib/types";

export interface UsePatientSessionResult {
  patient: Patient | null;
  /** False until localStorage has been read, so the UI never flashes signed-out. */
  hydrated: boolean;
  setPatient: (patient: Patient | null) => void;
  signOut: () => void;
}

function isPatient(value: unknown): value is Patient {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.user_code === "string" &&
    typeof record.full_name === "string" &&
    typeof record.phone === "string"
  );
}

/** Persisted patient identity for the device (no password, just SAATHI-XXXX). */
export function usePatientSession(): UsePatientSessionResult {
  const [patient, setPatientState] = useState<Patient | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStoredJson<unknown>(STORAGE_KEYS.patient);
    if (isPatient(stored)) setPatientState(stored);
    setHydrated(true);
  }, []);

  const setPatient = useCallback((next: Patient | null): void => {
    setPatientState(next);
    if (next) writeStoredJson(STORAGE_KEYS.patient, next);
    else writeStoredJson(STORAGE_KEYS.patient, null);
  }, []);

  const signOut = useCallback((): void => {
    setPatient(null);
  }, [setPatient]);

  return { patient, hydrated, setPatient, signOut };
}
