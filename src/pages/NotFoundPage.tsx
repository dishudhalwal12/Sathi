import { Link } from 'react-router-dom'

import { ArrowRightIcon } from '@/components/ui/icons'

export function NotFoundPage() {
  return (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div className="animate-slide-up max-w-md">
        <p className="text-sathi-300 text-sm font-semibold tracking-[0.2em] uppercase">404</p>
        <h1 className="text-ink mt-3 text-3xl font-bold tracking-tight">This path is uncharted</h1>
        <p className="text-ink-muted mt-2 text-sm leading-relaxed">
          The page you are looking for does not exist yet. Head back to the home screen and keep
          exploring.
        </p>
        <Link
          to="/"
          className="bg-sathi-500 shadow-glow hover:bg-sathi-400 mt-6 inline-flex h-11 items-center gap-2 rounded-xl px-5 text-sm font-semibold text-white transition-colors"
        >
          Back home
          <ArrowRightIcon className="size-4" />
        </Link>
      </div>
    </div>
  )
}
