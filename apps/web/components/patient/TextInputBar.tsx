"use client";

import { ArrowUp } from "lucide-react";

import { cn } from "@/lib/utils";

export interface TextInputBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
}

/**
 * The always-available text path. If the mic, WebSocket or TTS fails, this is
 * the fallback that keeps the product usable.
 */
export function TextInputBar({
  value,
  onChange,
  onSubmit,
  disabled = false,
  placeholder = "Type your question…",
}: TextInputBarProps): React.JSX.Element {
  const canSend = value.trim().length > 0 && !disabled;

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!canSend) return;
    onSubmit(value);
  };

  return (
    <div className="border-t border-line px-3 pb-3 pt-3 sm:px-5 sm:pb-4">
      <form onSubmit={submit} className="flex items-center gap-2">
        <label htmlFor="patient-message" className="sr-only">
          Message Saathi
        </label>
        <input
          id="patient-message"
          name="message"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          maxLength={400}
          placeholder={placeholder}
          aria-describedby="patient-message-hint"
          className={cn(
            "h-11 min-w-0 flex-1 rounded-xl border border-line bg-paper px-3.5 text-sm text-ink",
            "placeholder:text-ink-muted transition-colors",
            "focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10",
            "disabled:cursor-not-allowed disabled:bg-surface disabled:text-ink-muted",
          )}
        />
        <button
          type="submit"
          disabled={!canSend}
          aria-label="Send message"
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-paper transition-colors",
            "hover:bg-ink/90 disabled:pointer-events-none disabled:bg-pill disabled:text-ink-faint",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
          )}
        >
          <ArrowUp className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </form>
      <p id="patient-message-hint" className="mt-2 text-center text-[11px] text-ink-muted sm:text-left">
        Use Wispr Flow app for best results.
      </p>
    </div>
  );
}
