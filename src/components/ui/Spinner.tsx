import { cn } from '@/lib/cn'

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'border-sathi-300/40 border-t-sathi-300 inline-block size-5 animate-spin rounded-full border-2',
        className,
      )}
    />
  )
}
