import { useEffect, useSyncExternalStore } from 'react'

import { useAppStore, type ThemeMode } from '@/stores/useAppStore'

const QUERY = '(prefers-color-scheme: dark)'

function canMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
}

function subscribeSystemTheme(onChange: () => void): () => void {
  if (!canMatchMedia()) return () => {}

  const mql = window.matchMedia(QUERY)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}

function getSystemPrefersDark(): boolean {
  if (!canMatchMedia()) return true
  return window.matchMedia(QUERY).matches
}

function getSystemSnapshot(): boolean {
  // During SSR/initial hydration assume dark, matching the default theme-color.
  return true
}

/** Resolves the user preference (`light` | `dark` | `system`) to a concrete theme. */
export function useResolvedTheme(): 'light' | 'dark' {
  const theme = useAppStore((state) => state.theme)
  const systemPrefersDark = useSyncExternalStore(
    subscribeSystemTheme,
    getSystemPrefersDark,
    getSystemSnapshot,
  )

  return theme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : theme
}

/** Keeps the `<html>` class list and theme-color meta in sync with the resolved theme. */
export function applyResolvedTheme(resolved: 'light' | 'dark'): void {
  const root = document.documentElement
  root.classList.toggle('dark', resolved === 'dark')
  root.classList.toggle('light', resolved === 'light')

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) {
    meta.content = resolved === 'dark' ? '#0b0b12' : '#faf9ff'
  }
}

/** Full theme controller: resolution + DOM application. */
export function useTheme(): {
  theme: ThemeMode
  resolvedTheme: 'light' | 'dark'
  setTheme: (theme: ThemeMode) => void
  cycleTheme: () => void
} {
  const theme = useAppStore((state) => state.theme)
  const setTheme = useAppStore((state) => state.setTheme)
  const cycleTheme = useAppStore((state) => state.cycleTheme)
  const resolvedTheme = useResolvedTheme()

  // Synchronising the DOM with React state is an external-system side effect,
  // which is exactly what effects are for.
  useEffect(() => {
    applyResolvedTheme(resolvedTheme)
  }, [resolvedTheme])

  return { theme, resolvedTheme, setTheme, cycleTheme }
}
