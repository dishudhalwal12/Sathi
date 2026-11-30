import { Link, Outlet, ScrollRestoration } from 'react-router-dom'

import { BottomNav } from '@/components/layout/BottomNav'
import { OfflineBanner } from '@/components/system/OfflineBanner'
import { SettingsIcon } from '@/components/ui/icons'

function Header() {
  return (
    <header className="bg-surface/80 sticky top-0 z-30 border-b border-white/6 backdrop-blur-xl">
      <div className="container-app flex h-16 items-center justify-between gap-3">
        <Link
          to="/"
          className="group flex items-center gap-2.5 rounded-xl focus-visible:outline-offset-4"
          aria-label="Sathi home"
        >
          <span className="from-sathi-400 to-sathi-600 shadow-glow grid size-9 place-items-center rounded-xl bg-gradient-to-br text-sm font-black text-white">
            S
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-ink text-base font-bold tracking-tight">Sathi</span>
            <span className="text-ink-muted mt-1 text-[11px] font-medium">
              your everyday companion
            </span>
          </span>
        </Link>

        <Link
          to="/settings"
          aria-label="Settings"
          className="text-ink-muted hover:text-ink grid size-10 place-items-center rounded-xl transition-colors hover:bg-white/6"
        >
          <SettingsIcon className="size-5" />
        </Link>
      </div>
    </header>
  )
}

/**
 * Root layout for every route. Owns the persistent chrome (header, bottom nav,
 * offline banner) and restores scroll position on navigation.
 */
export function AppShell() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="focus:bg-surface-raised focus:text-ink sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:px-4 focus:py-2"
      >
        Skip to content
      </a>

      <Header />
      <OfflineBanner />

      <main id="main" className="container-app flex-1 pt-6 pb-28">
        <Outlet />
      </main>

      <BottomNav />
      <ScrollRestoration />
    </div>
  )
}
