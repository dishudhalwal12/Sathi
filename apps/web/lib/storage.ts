/**
 * Small, SSR-safe wrapper around localStorage for the handful of preferences
 * Saathi persists on-device. Every helper is a no-op on the server.
 */

export const STORAGE_KEYS = {
  apiBase: "saathi.apiBase",
  theme: "saathi.theme",
  voice: "saathi.voice",
  speed: "saathi.speed",
  language: "saathi.language",
  draft: "saathi.draft",
  installDismissed: "saathi.installDismissed",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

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
    if (value === null || value === "") {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    /* storage may be full or disabled — preferences simply don't persist */
  }
}

export function readStoredNumber(key: string, fallback: number): number {
  const raw = readStoredString(key);
  if (raw === null) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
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

/** Remove every Saathi key + cached responses. Returns the cleared key names. */
export async function clearAppData(): Promise<string[]> {
  if (!isBrowser()) return [];
  const cleared: string[] = [];
  try {
    for (const key of Object.values(STORAGE_KEYS)) {
      if (window.localStorage.getItem(key) !== null) {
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
