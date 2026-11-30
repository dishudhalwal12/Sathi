import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

export interface SpinnerProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  label?: string;
}

const SIZES: Record<NonNullable<SpinnerProps["size"]>, string> = {
  sm: "size-3.5",
  md: "size-5",
  lg: "size-7",
};

/** Minimal accessible loading spinner (inherits currentColor). */
export function Spinner({ className, size = "md", label }: SpinnerProps): React.JSX.Element {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("inline-flex items-center justify-center", className)}
    >
      <Loader2 className={cn(SIZES[size], "animate-spin")} aria-hidden="true" />
    </span>
  );
}
