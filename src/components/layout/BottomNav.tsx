import { NavLink } from 'react-router-dom'

import { CompassIcon, HomeIcon, UserIcon } from '@/components/ui/icons'
import { cn } from '@/lib/cn'

const items = [
  { to: '/', label: 'Home', icon: HomeIcon, end: true },
  { to: '/explore', label: 'Explore', icon: CompassIcon, end: false },
  { to: '/profile', label: 'Profile', icon: UserIcon, end: false },
] as const

/** Mobile-first bottom navigation with safe-area padding for installed PWAs. */
export function BottomNav() {
  return (
    <nav
      aria-label="Primary"
      className="bg-surface/90 fixed inset-x-0 bottom-0 z-30 border-t border-white/8 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
    >
      <ul className="container-app flex h-16 items-stretch justify-around">
        {items.map(({ to, label, icon: Icon, end }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                  isActive ? 'text-sathi-300' : 'text-ink-muted hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'grid size-9 place-items-center rounded-xl transition-colors',
                      isActive && 'bg-sathi-500/15',
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
