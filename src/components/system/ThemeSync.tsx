import { useTheme } from '@/hooks/useTheme'

/**
 * Applies the resolved theme to `<html>` and the `theme-color` meta tag.
 * Rendered once at the app root.
 */
export function ThemeSync() {
  useTheme()
  return null
}
