import { Badge } from '@/components/ui/Badge'
import { Card, CardDescription, CardTitle } from '@/components/ui/Card'
import { CompassSparkIcon } from '@/components/ui/icons'

const placeholders = [
  {
    title: 'Conversations',
    description: 'Threads, voice notes, and gentle nudges to keep in touch.',
    tag: 'feature',
  },
  {
    title: 'Moments',
    description: 'A shared timeline of small wins and big milestones.',
    tag: 'feature',
  },
  {
    title: 'Circles',
    description: 'Tiny groups of people who show up for each other.',
    tag: 'idea',
  },
  {
    title: 'Check-ins',
    description: 'One-tap “how are you?” prompts with smart reminders.',
    tag: 'idea',
  },
] as const

export function ExplorePage() {
  return (
    <div className="animate-slide-up space-y-6">
      <header className="space-y-2">
        <h1 className="text-ink text-2xl font-bold tracking-tight">Explore</h1>
        <p className="text-ink-muted max-w-xl text-sm leading-relaxed">
          A canvas for the next features. Each card is a placeholder — replace it with the real flow
          once the product direction is locked in.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2">
        {placeholders.map((item) => (
          <Card key={item.title} interactive className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <span className="bg-sathi-500/15 text-sathi-300 grid size-10 place-items-center rounded-xl">
                <CompassSparkIcon className="size-5" />
              </span>
              <Badge tone="neutral">{item.tag}</Badge>
            </div>
            <div>
              <CardTitle>{item.title}</CardTitle>
              <CardDescription>{item.description}</CardDescription>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
