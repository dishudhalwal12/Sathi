import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemeMode = 'light' | 'dark' | 'system'

interface AppState {
  /** User preference. `system` follows the OS setting. */
  theme: ThemeMode
  setTheme: (theme: ThemeMode) => void
  /** Cycles light → dark → system. */
  cycleTheme: () => void
}

const nextTheme: Record<ThemeMode, ThemeMode> = {
  light: 'dark',
  dark: 'system',
  system: 'light',
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      theme: 'system',
      setTheme: (theme) => set({ theme }),
      cycleTheme: () => set((state) => ({ theme: nextTheme[state.theme] })),
    }),
    {
      name: 'sathi-app',
      version: 1,
      partialize: (state) => ({ theme: state.theme }),
    },
  ),
)
