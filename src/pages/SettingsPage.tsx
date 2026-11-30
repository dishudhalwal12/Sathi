import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardTitle } from '@/components/ui/Card'
import { DownloadIcon, MonitorIcon, MoonIcon, SunIcon, WifiIcon } from '@/components/ui/icons'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { usePwaInstall } from '@/hooks/usePwaInstall'
import { useTheme } from '@/hooks/useTheme'
import { appInfo } from '@/lib/app-info'
import { cn } from '@/lib/cn'
import { useAppStore, type ThemeMode } from '@/stores/useAppStore'

const themeOptions: { value: ThemeMode; label: string; icon: typeof SunIcon }[] = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
]

function ThemeSection() {
  const { theme, setTheme, resolvedTheme } = useTheme()

  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Currently showing the <span className="text-ink font-medium">{resolvedTheme}</span>{' '}
            theme.
          </CardDescription>
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label="Theme"
        className="bg-surface mt-4 grid grid-cols-3 gap-2 rounded-xl p-1 ring-1 ring-white/6"
      >
        {themeOptions.map(({ value, label, icon: Icon }) => {
          const active = theme === value
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setTheme(value)}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all',
                active
                  ? 'bg-surface-raised text-ink shadow-sm ring-1 ring-white/10'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          )
        })}
      </div>
    </Card>
  )
}

function InstallSection() {
  const { canInstall, isInstalled, promptInstall } = usePwaInstall()

  return (
    <Card>
      <CardTitle>Installation</CardTitle>
      <CardDescription>
        Sathi works offline once installed. On iOS use Share → “Add to Home Screen”.
      </CardDescription>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge tone={isInstalled ? 'success' : 'neutral'}>
          {isInstalled ? 'Installed' : canInstall ? 'Ready to install' : 'Browser-managed'}
        </Badge>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void promptInstall()}
          disabled={!canInstall || isInstalled}
        >
          <DownloadIcon className="size-4" />
          Install
        </Button>
      </div>
    </Card>
  )
}

function StorageSection() {
  function resetLocalData() {
    try {
      localStorage.clear()
    } finally {
      window.location.reload()
    }
  }

  return (
    <Card>
      <CardTitle>Local data</CardTitle>
      <CardDescription>
        Preferences are stored on this device only. Resetting clears the theme and any cached local
        state.
      </CardDescription>
      <Button size="sm" variant="danger" className="mt-4" onClick={resetLocalData}>
        Reset local data
      </Button>
    </Card>
  )
}

export function SettingsPage() {
  const online = useOnlineStatus()
  const resetTheme = useAppStore((state) => state.setTheme)

  return (
    <div className="animate-slide-up space-y-6">
      <header className="space-y-2">
        <h1 className="text-ink text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-ink-muted text-sm">Tune the shell before you build on top of it.</p>
      </header>

      <ThemeSection />
      <InstallSection />

      <Card>
        <CardTitle>Connection</CardTitle>
        <CardDescription>
          Requests are cached by the service worker; screens stay available without a network.
        </CardDescription>
        <div className="mt-4 flex items-center gap-2">
          <Badge tone={online ? 'success' : 'warning'}>
            <WifiIcon className="size-3.5" />
            {online ? 'Online' : 'Offline'}
          </Badge>
          <Button size="sm" variant="ghost" onClick={() => resetTheme('system')}>
            Reset theme preference
          </Button>
        </div>
      </Card>

      <StorageSection />

      <Card>
        <CardTitle>About</CardTitle>
        <dl className="mt-3 grid gap-2 text-sm">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-ink-muted">Version</dt>
            <dd className="text-ink font-mono">{appInfo.version}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-ink-muted">Built</dt>
            <dd className="text-ink font-mono">{new Date(appInfo.buildTime).toLocaleString()}</dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-ink-muted">Repository</dt>
            <dd>
              <a
                href={appInfo.repository}
                target="_blank"
                rel="noreferrer noopener"
                className="text-sathi-300 hover:text-sathi-200 font-medium"
              >
                GitHub
              </a>
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  )
}
