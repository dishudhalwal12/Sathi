import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card, CardDescription, CardTitle } from '@/components/ui/Card'
import { UserIcon } from '@/components/ui/icons'
import { appInfo } from '@/lib/app-info'

export function ProfilePage() {
  return (
    <div className="animate-slide-up space-y-6">
      <header className="space-y-2">
        <h1 className="text-ink text-2xl font-bold tracking-tight">Profile</h1>
        <p className="text-ink-muted text-sm">Your space, your people, your pace.</p>
      </header>

      <Card className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
        <span className="from-sathi-500/30 to-sathi-700/30 text-sathi-200 grid size-16 shrink-0 place-items-center rounded-2xl bg-gradient-to-br ring-1 ring-white/10">
          <UserIcon className="size-8" />
        </span>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Guest</CardTitle>
            <Badge tone="brand">local only</Badge>
          </div>
          <CardDescription>
            Authentication is not wired up yet. Add your provider of choice and persist the session
            in the app store.
          </CardDescription>
        </div>
        <Button variant="secondary" disabled>
          Sign in soon
        </Button>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Streak', value: '—' },
          { label: 'Connections', value: '—' },
          { label: 'Check-ins', value: '—' },
        ].map((stat) => (
          <Card key={stat.label} className="text-center">
            <p className="text-ink text-2xl font-bold tracking-tight">{stat.value}</p>
            <p className="text-ink-muted mt-1 text-xs font-medium tracking-wider uppercase">
              {stat.label}
            </p>
          </Card>
        ))}
      </div>

      <Card>
        <CardTitle>About this build</CardTitle>
        <CardDescription>
          {appInfo.name} v{appInfo.version} · built {new Date(appInfo.buildTime).toLocaleString()}
        </CardDescription>
      </Card>
    </div>
  )
}
