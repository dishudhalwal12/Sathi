/**
 * SSR-safe localStorage helpers. Every function is a no-op on the server and
 * swallows quota/private-mode failures — the app must never crash because
 * storage is unavailable.
 */

export const STORAGE_KEYS = {
  patient: "saathi.patient",
  doctor: "saathi.doctor",
  muted: "saathi.muted",
  apiBase: "saathi.apiBase",
  checkinPrefix: "saathi.checkin.",
  mockPatients: "saathi.mock.patients",
  mockDoctors: "saathi.mock.doctors",
  mockClinicPrefix: "saathi.mock.clinic.",
} as const;

export function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function readStoredString(key: string): string | null {
  if (!isBrowser()) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStoredString(key: string, value: string | null): void {
  if (!isBrowser()) return;
  try {
    if (value === null || value === "") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* storage may be full or disabled — the preference simply doesn't persist */
  }
}

export function readStoredBool(key: string, fallback = false): boolean {
  const raw = readStoredString(key);
  if (raw === null) return fallback;
  return raw === "true";
}

export function writeStoredBool(key: string, value: boolean): void {
  writeStoredString(key, value ? "true" : "false");
}

export function readStoredJson<T>(key: string): T | null {
  const raw = readStoredString(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeStoredJson(key: string, value: unknown): void {
  try {
    writeStoredString(key, JSON.stringify(value));
  } catch {
    /* circular data can only come from a programming error — ignore */
  }
}

export function removeStored(key: string): void {
  writeStoredString(key, null);
}

/** Remove every Saathi key + cached responses. Returns the cleared key names. */
export async function clearAppData(): Promise<string[]> {
  if (!isBrowser()) return [];
  const cleared: string[] = [];
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("saathi.")) {
        window.localStorage.removeItem(key);
        cleared.push(key);
      }
    }
  } catch {
    /* ignore */
  }
  try {
    if ("caches" in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name)));
    }
  } catch {
    /* ignore */
  }
  return cleared;
}
