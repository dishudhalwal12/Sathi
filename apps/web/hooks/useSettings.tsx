"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { DEFAULT_API_BASE } from "@/lib/api";
import {
  readStoredNumber,
  readStoredString,
  STORAGE_KEYS,
  writeStoredString,
} from "@/lib/storage";
import { clamp } from "@/lib/utils";

export type LanguageHint = "auto" | "hi" | "en";

export interface Preferences {
  /** Empty string means "use the compiled-in default". */
  apiBase: string;
  voice: string;
  speed: number;
  language: LanguageHint;
}

export const DEFAULT_PREFERENCES: Preferences = {
  apiBase: "",
  voice: "default",
  speed: 1,
  language: "auto",
};

export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2;
export const SPEED_STEP = 0.05;

interface PreferencesContextValue {
  prefs: Preferences;
  ready: boolean;
  setPref: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  reset: () => void;
  effectiveApiBase: string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function isLanguageHint(value: string | null): value is LanguageHint {
  return value === "auto" || value === "hi" || value === "en";
}

function loadPreferences(): Preferences {
  const apiBase = readStoredString(STORAGE_KEYS.apiBase) ?? DEFAULT_PREFERENCES.apiBase;
  const voice = readStoredString(STORAGE_KEYS.voice) ?? DEFAULT_PREFERENCES.voice;
  const speedRaw = readStoredNumber(STORAGE_KEYS.speed, DEFAULT_PREFERENCES.speed);
  const languageRaw = readStoredString(STORAGE_KEYS.language);
  return {
    apiBase,
    voice: voice.trim() || DEFAULT_PREFERENCES.voice,
    speed: clamp(speedRaw, SPEED_MIN, SPEED_MAX),
    language: isLanguageHint(languageRaw) ? languageRaw : DEFAULT_PREFERENCES.language,
  };
}

export function PreferencesProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPrefs(loadPreferences());
    setReady(true);
  }, []);

  const setPref = useCallback(
    <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
      setPrefs((current) => {
        const next = { ...current, [key]: value };
        switch (key) {
          case "apiBase":
            writeStoredString(STORAGE_KEYS.apiBase, String(value).trim());
            break;
          case "voice":
            writeStoredString(STORAGE_KEYS.voice, String(value));
            break;
          case "speed":
            writeStoredString(STORAGE_KEYS.speed, String(value));
            break;
          case "language":
            writeStoredString(STORAGE_KEYS.language, String(value));
            break;
          default:
            break;
        }
        return next;
      });
    },
    [],
  );

  const reset = useCallback(() => {
    writeStoredString(STORAGE_KEYS.apiBase, null);
    writeStoredString(STORAGE_KEYS.voice, null);
    writeStoredString(STORAGE_KEYS.speed, null);
    writeStoredString(STORAGE_KEYS.language, null);
    setPrefs(DEFAULT_PREFERENCES);
  }, []);

  const effectiveApiBase = (prefs.apiBase.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");

  const value = useMemo<PreferencesContextValue>(
    () => ({ prefs, ready, setPref, reset, effectiveApiBase }),
    [prefs, ready, setPref, reset, effectiveApiBase],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error("usePreferences must be used inside <PreferencesProvider>.");
  }
  return context;
}
