"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

import type { CallTurn, StreamingTurn } from "@/hooks/useVoiceCall";
import { cn, formatClock, isDevanagari } from "@/lib/utils";

export interface TranscriptFeedProps {
  turns: CallTurn[];
  streaming: StreamingTurn | null;
}

/** Collapsible dictation-style transcript, modelled on Wispr Flow's log. */
export function TranscriptFeed({ turns, streaming }: TranscriptFeedProps): React.JSX.Element | null {
  const [open, setOpen] = useState(true);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (!list) return;
    list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [turns.length, streaming?.text, open]);

  if (turns.length === 0 && !streaming) return null;

  const count = turns.length + (streaming ? 1 : 0);

  return (
    <section
      aria-label="Live transcript"
      className="mt-6 overflow-hidden rounded-xl border border-line bg-surface/60"
    >
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-expanded={open}
        aria-controls="transcript-list"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
      >
        <span className="flex items-center gap-2">
          <span className="micro-text text-ink-muted">Live transcript</span>
          <span className="rounded-full bg-paper px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
            {count}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-4 text-ink-muted transition-transform duration-200",
            open ? "rotate-180" : "rotate-0",
          )}
          strokeWidth={1.6}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <ol
          id="transcript-list"
          ref={listRef}
          aria-live="polite"
          aria-relevant="additions text"
          className="max-h-[248px] space-y-3 overflow-y-auto border-t border-line px-4 py-3"
        >
          {turns.map((turn) => (
            <li key={turn.id} className="flex gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[9px] font-medium",
                  turn.role === "user" ? "bg-pill text-ink-secondary" : "bg-ink text-paper",
                )}
              >
                {turn.role === "user" ? "Y" : "S"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="micro-text text-ink-muted">
                    {turn.role === "user" ? "You" : "Saathi"}
                  </span>
                  <time
                    dateTime={new Date(turn.at).toISOString()}
                    className="font-mono text-[10px] text-ink-muted"
                  >
                    {formatClock(turn.at)}
                  </time>
                </div>
                <p
                  lang={isDevanagari(turn.text) ? "hi" : undefined}
                  className={cn(
                    "mt-0.5 text-[13.5px] leading-relaxed",
                    turn.role === "user" ? "text-ink-secondary" : "text-ink",
                  )}
                >
                  {turn.text}
                </p>
              </div>
            </li>
          ))}

          {streaming ? (
            <li className="flex gap-2.5" aria-hidden="true">
              <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-ink text-[9px] font-medium text-paper">
                S
              </span>
              <div className="min-w-0 flex-1">
                <span className="micro-text text-ink-muted">Saathi</span>
                <p
                  lang={isDevanagari(streaming.text) ? "hi" : undefined}
                  className="mt-0.5 text-[13.5px] leading-relaxed text-ink"
                >
                  {streaming.text}
                  <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-blink bg-ink align-middle motion-reduce:animate-none" />
                </p>
              </div>
            </li>
          ) : null}
        </ol>
      ) : null}
    </section>
  );
}
