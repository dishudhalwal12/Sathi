import type { HTMLAttributes } from 'react'

import { cn } from '@/lib/cn'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  interactive?: boolean
}

export function Card({ className, interactive = false, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-card bg-surface-raised p-5 ring-1 ring-white/8',
        interactive &&
          'hover:ring-sathi-400/40 transition-transform duration-200 hover:-translate-y-0.5',
        className,
      )}
      {...rest}
    />
  )
}

export function CardTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn('text-ink text-base font-semibold tracking-tight', className)} {...rest} />
  )
}

export function CardDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-ink-muted mt-1 text-sm leading-relaxed', className)} {...rest} />
}
