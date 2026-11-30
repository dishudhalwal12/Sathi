import { useOnlineStatusAttribute } from '@/hooks/useOnlineStatus'

/** Mirrors connectivity onto `<html data-online>` for CSS-only reactions. */
export function OnlineStatusListener() {
  useOnlineStatusAttribute()
  return null
}
