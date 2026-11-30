import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

const TONES: Record<BadgeTone, string> = {
  neutral: "border-line-strong bg-surface-2/80 text-ink-muted",
  accent: "border-saathi-500/40 bg-saathi-500/12 text-saathi-200 light:text-saathi-700",
  success: "border-emerald-500/35 bg-emerald-500/12 text-emerald-300 light:text-emerald-700",
  warning: "border-amber-500/35 bg-amber-500/12 text-amber-300 light:text-amber-700",
  danger: "border-rose-500/35 bg-rose-500/12 text-rose-300 light:text-rose-700",
};

const DOTS: Record<BadgeTone, string> = {
  neutral: "bg-ink-subtle",
  accent: "bg-saathi-400",
  success: "bg-emerald-400",
  warning: "bg-amber-400",
  danger: "bg-rose-400",
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  pulse?: boolean;
  children: ReactNode;
}

export function Badge({
  className,
  tone = "neutral",
  dot = false,
  pulse = false,
  children,
  ...props
}: BadgeProps): React.JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-medium leading-none tracking-wide",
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
                "absolute inline-flex size-full animate-ping rounded-full opacity-70",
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
