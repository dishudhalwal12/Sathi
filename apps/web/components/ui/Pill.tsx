import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type PillTone = "neutral" | "live" | "wait" | "info" | "alert" | "outline";

const TONES: Record<PillTone, string> = {
  neutral: "bg-surface text-ink-secondary",
  live: "bg-live-soft text-live",
  wait: "bg-wait-soft text-wait",
  info: "bg-info-soft text-info",
  alert: "bg-alert-soft text-alert",
  outline: "border border-line bg-paper text-ink-muted",
};

const DOTS: Record<PillTone, string> = {
  neutral: "bg-ink-faint",
  live: "bg-live",
  wait: "bg-wait",
  info: "bg-info",
  alert: "bg-alert",
  outline: "bg-ink-faint",
};

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: PillTone;
  dot?: boolean;
  pulse?: boolean;
  children: ReactNode;
}

/** Status pill from the design system (live / waiting / offline / alert). */
export function Pill({
  className,
  tone = "neutral",
  dot = false,
  pulse = false,
  children,
  ...props
}: PillProps): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium leading-none",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {dot ? (
        <span className="relative flex size-1.5" aria-hidden="true">
          {pulse ? (
            <span
              className={cn(
                "absolute inline-flex size-full animate-ping rounded-full opacity-60 motion-reduce:animate-none",
                DOTS[tone],
              )}
            />
          ) : null}
          <span className={cn("relative inline-flex size-1.5 rounded-full", DOTS[tone])} />
        </span>
      ) : null}
      {children}
    </span>
  );
}
