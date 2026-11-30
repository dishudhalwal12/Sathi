import { AudioWaveform } from "lucide-react";

import { cn } from "@/lib/utils";

/** Square mark: hairline card + charcoal waveform. Used in headers and dialogs. */
export function BrandMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-xl border border-line bg-paper text-ink",
        className,
      )}
    >
      <AudioWaveform className="size-[18px]" strokeWidth={1.6} />
    </span>
  );
}

export function Wordmark({ className }: { className?: string }): React.JSX.Element {
  return (
    <span className={cn("text-[17px] font-semibold tracking-[-0.02em] text-ink", className)}>
      Saathi
    </span>
  );
}

/** Saathi lockup used in the patient header. */
export function Logo({ className }: { className?: string }): React.JSX.Element {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="flex flex-col leading-none">
        <Wordmark />
        <span className="micro-text mt-1 text-ink-muted">Voice receptionist</span>
      </span>
    </span>
  );
}
