"use client";

import { useId } from "react";
import { ArrowRight, AudioLines, Mic } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";

export interface CommandFieldProps {
  /** What the doctor is being asked for, e.g. "Not available on Sunday and Monday". */
  label: string;
  placeholder: string;
  /** Three or four sentences that work, so nobody has to guess the grammar. */
  examples: ReadonlyArray<string>;
  /** Verb on the submit button, e.g. "Preview" or "Search". */
  action: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  busy?: boolean;
  hint?: string;
  className?: string;
}

/**
 * The dictation field the hackathon is built around.
 *
 * Wispr Flow types into whatever field has focus, so the only job here is to be
 * an obvious, comfortable place to speak into: a quiet input, a visible Wispr
 * marker, Enter to send, and example sentences one tap away.
 */
export function CommandField({
  label,
  placeholder,
  examples,
  action,
  value,
  onChange,
  onSubmit,
  busy = false,
  hint = "Focus this field, hold your Wispr Flow shortcut, speak, then press Enter.",
  className,
}: CommandFieldProps): React.JSX.Element {
  const id = useId();

  return (
    <div className={cn("space-y-2.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-secondary">
          {label}
        </label>
        <span className="micro-text inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-2 py-1 text-ink-muted">
          <Mic className="size-3" strokeWidth={1.6} aria-hidden="true" />
          Wispr Flow
        </span>
      </div>

      <form
        className="flex items-stretch gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <div className="relative min-w-0 flex-1">
          <AudioLines
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint"
            strokeWidth={1.6}
            aria-hidden="true"
          />
          <input
            id={id}
            type="text"
            value={value}
            autoComplete="off"
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onChange("");
            }}
            aria-describedby={`${id}-hint`}
            className={cn(
              "h-11 w-full rounded-xl border border-line bg-paper pl-9 pr-3 text-sm text-ink",
              "placeholder:text-ink-muted transition-colors",
              "focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10",
            )}
          />
        </div>
        <Button type="submit" loading={busy} disabled={busy || !value.trim()}>
          {!busy ? <ArrowRight className="size-4" strokeWidth={1.7} aria-hidden="true" /> : null}
          {action}
        </Button>
      </form>

      <p id={`${id}-hint`} className="text-[11px] leading-relaxed text-ink-muted">
        {hint}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="micro-text text-ink-faint">Try</span>
        {examples.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => onChange(example)}
            className={cn(
              "rounded-full border border-line bg-paper px-2.5 py-1 text-[11px] text-ink-secondary",
              "transition-colors hover:border-line-strong hover:bg-surface hover:text-ink",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink",
            )}
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}
