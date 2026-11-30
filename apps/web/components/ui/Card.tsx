import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Rounded, softly-lit surface used for every panel in the app. */
export function Card({
  className,
  glow = false,
  ...props
}: HTMLAttributes<HTMLDivElement> & { glow?: boolean }): React.JSX.Element {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border border-line bg-surface-1/85 p-5 shadow-[0_18px_50px_-30px_rgba(0,0,0,0.9)]",
        "backdrop-blur-sm",
        glow && "before:pointer-events-none before:absolute before:inset-x-0 before:-top-24 before:h-40 before:bg-[radial-gradient(60%_100%_at_50%_100%,rgba(109,93,252,0.28),transparent_75%)]",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={cn("mb-4 flex items-start justify-between gap-3", className)}>
      <div className="flex items-start gap-3">
        {icon ? (
          <span className="mt-0.5 grid size-9 place-items-center rounded-xl border border-line-strong bg-surface-2 text-saathi-300">
            {icon}
          </span>
        ) : null}
        <div>
          <h2 className="text-[0.95rem] font-semibold tracking-tight text-ink">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
