import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom'

import { Button } from '@/components/ui/Button'

/** Router-level error boundary (also used as `errorElement`). */
export function ErrorBoundary() {
  const error = useRouteError()

  const status = isRouteErrorResponse(error) ? error.status : undefined
  const message = isRouteErrorResponse(error)
    ? `${error.statusText || 'Request failed'} — the page could not be loaded.`
    : error instanceof Error
      ? error.message
      : 'Something unexpected happened.'

  return (
    <div className="bg-surface grid min-h-dvh place-items-center px-4">
      <div className="max-w-md text-center">
        <p className="text-sathi-300 text-sm font-semibold tracking-widest uppercase">
          {status ?? 'Error'}
        </p>
        <h1 className="text-ink mt-3 text-3xl font-bold tracking-tight">This page hit a snag</h1>
        <p className="text-ink-muted mt-2 text-sm leading-relaxed">{message}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <Button onClick={() => window.location.reload()}>Reload</Button>
          <Link
            to="/"
            className="bg-surface-raised text-ink hover:bg-surface-overlay inline-flex h-11 items-center justify-center rounded-xl px-5 text-sm font-semibold ring-1 ring-white/10 transition-colors"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  )
}
