import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { WifiOffIcon } from '@/components/ui/icons'

/** Slim banner shown while the device is offline. */
export function OfflineBanner() {
  const online = useOnlineStatus()

  if (online) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-fade-in border-b border-amber-400/20 bg-amber-500/12"
    >
      <div className="container-app flex items-center gap-2 py-2 text-xs font-medium text-amber-200">
        <WifiOffIcon className="size-4 shrink-0" />
        <span>You are offline — cached screens are still available.</span>
      </div>
    </div>
  )
}
