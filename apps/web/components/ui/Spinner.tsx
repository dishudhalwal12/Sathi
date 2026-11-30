import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

export function Spinner({ className }: { className?: string }): React.JSX.Element {
  return (
    <Loader2
      className={cn("size-4 animate-spin text-ink-muted motion-reduce:animate-none", className)}
      strokeWidth={1.6}
      aria-hidden="true"
    />
  );
}
