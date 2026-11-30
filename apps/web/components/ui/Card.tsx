import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/** The single white surface used for every panel in the app. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn("rounded-2xl border border-line bg-paper shadow-hairline", className)}
      {...props}
    />
  );
}

/** Inner, quieter surface (nested lists, transcript, empty states). */
export function CardInset({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  return (
    <div
      className={cn("rounded-xl border border-line bg-surface/70", className)}
      {...props}
    />
  );
}
