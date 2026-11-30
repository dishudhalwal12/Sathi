import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardTitle } from '@/components/ui/Card'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { usePwaInstall } from '@/hooks/usePwaInstall'
import { useResolvedTheme } from '@/hooks/useTheme'
import { appInfo } from '@/lib/app-info'
import {
  ArrowRightIcon,
  CheckIcon,
  DownloadIcon,
  SparkIcon,
  WifiIcon,
  WifiOffIcon,
} from '@/components/ui/icons'

function greeting(): string {
  const hour = new Date().getHours()
  if (hour < 5) return 'Still up?'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  if (hour < 21) return 'Good evening'
  return 'Good night'
}

function InstallCard() {
  const { canInstall, isInstalled, promptInstall } = usePwaInstall()

  if (isInstalled) {
    return (
      <Card className="flex items-center gap-4 ring-emerald-400/20">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-300">
          <CheckIcon className="size-5" />
        </span>
        <div>
          <CardTitle>Installed</CardTitle>
          <CardDescription>Sathi is running as an app — offline ready.</CardDescription>
        </div>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-4">
        <span className="bg-sathi-500/15 text-sathi-300 grid size-11 shrink-0 place-items-center rounded-xl">
          <DownloadIcon className="size-5" />
        </span>
        <div>
          <CardTitle>Install Sathi</CardTitle>
          <CardDescription>
            Add Sathi to your home screen for a native, offline-first experience.
          </CardDescription>
        </div>
      </div>
      <Button
        variant="primary"
        onClick={() => void promptInstall()}
        disabled={!canInstall}
        title={canInstall ? undefined : 'Use your browser menu → “Add to Home Screen”'}
        className="shrink-0"
      >
        {canInstall ? 'Install app' : 'Use browser menu'}
      </Button>
    </Card>
  )
}

export function HomePage() {
  const online = useOnlineStatus()
  const resolvedTheme = useResolvedTheme()

  return (
    <div className="animate-slide-up space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">
            <SparkIcon className="size-3.5" />
            {appInfo.name} · v{appInfo.version}
          </Badge>
          <Badge tone={online ? 'success' : 'warning'}>
            {online ? <WifiIcon className="size-3.5" /> : <WifiOffIcon className="size-3.5" />}
            {online ? 'Online' : 'Offline'}
          </Badge>
          <Badge tone="neutral">{resolvedTheme} theme</Badge>
        </div>

        <h1 className="text-ink text-3xl font-bold tracking-tight sm:text-4xl">
          {greeting()}.
          <span className="from-sathi-300 via-sathi-200 to-sathi-400 block bg-gradient-to-r bg-clip-text text-transparent">
            Let&apos;s build something that matters.
          </span>
        </h1>
        <p className="text-ink-muted max-w-xl text-sm leading-relaxed">
          This is the hackathon starting line: an installable, offline-ready PWA shell with routing,
          theming, testing and CI already wired up. Pick a card below and start shipping.
        </p>
      </section>

      <InstallCard />

      <section className="grid gap-4 sm:grid-cols-2">
        <Card interactive className="flex flex-col justify-between gap-4">
          <div>
            <CardTitle>Ship a feature</CardTitle>
            <CardDescription>
              Drop new screens in <code className="text-sathi-200">src/pages</code>, register them
              in the router, and reuse the UI primitives.
            </CardDescription>
          </div>
          <Link
            to="/explore"
            className="text-sathi-300 hover:text-sathi-200 inline-flex items-center gap-1.5 text-sm font-semibold"
          >
            Open Explore <ArrowRightIcon className="size-4" />
          </Link>
        </Card>

        <Card interactive className="flex flex-col justify-between gap-4">
          <div>
            <CardTitle>Make it yours</CardTitle>
            <CardDescription>
              Theme tokens live in <code className="text-sathi-200">src/styles/index.css</code>.
              Panels, badges and buttons all follow the accent scale.
            </CardDescription>
          </div>
          <Link
            to="/settings"
            className="text-sathi-300 hover:text-sathi-200 inline-flex items-center gap-1.5 text-sm font-semibold"
          >
            Open Settings <ArrowRightIcon className="size-4" />
          </Link>
        </Card>
      </section>

      <Card className="ring-white/6">
        <CardTitle>Foundation checklist</CardTitle>
        <ul className="text-ink-muted mt-3 grid gap-2 text-sm sm:grid-cols-2">
          {[
            'PWA manifest + service worker',
            'Offline shell & runtime caching',
            'Theming with system preference',
            'Typescript strict mode',
            'Vitest + Testing Library',
            'ESLint + Prettier + CI',
          ].map((item) => (
            <li key={item} className="flex items-center gap-2">
              <CheckIcon className="size-4 shrink-0 text-emerald-400" />
              {item}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
