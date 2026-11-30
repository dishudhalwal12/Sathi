import { useEffect, useSyncExternalStore } from 'react'

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

function getSnapshot(): boolean {
  return navigator.onLine
}

function getServerSnapshot(): boolean {
  return true
}

/** Live network status, re-rendering on `online` / `offline` events. */
export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

/**
 * Registers `online` / `offline` listeners and mirrors the status into a
 * data attribute so CSS can react globally without re-rendering the tree.
 */
export function useOnlineStatusAttribute(): boolean {
  const online = useOnlineStatus()

  useEffect(() => {
    document.documentElement.dataset.online = String(online)
    return () => {
      delete document.documentElement.dataset.online
    }
  }, [online])

  return online
}
