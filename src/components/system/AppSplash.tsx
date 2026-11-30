import { Spinner } from '@/components/ui/Spinner'

/** Branded fallback used while lazy routes load. */
export function AppSplash() {
  return (
    <div className="bg-surface grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-4">
        <span className="from-sathi-400 to-sathi-600 shadow-glow grid size-14 place-items-center rounded-2xl bg-gradient-to-br text-xl font-black text-white">
          S
        </span>
        <Spinner />
      </div>
    </div>
  )
}
