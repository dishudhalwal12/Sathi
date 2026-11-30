import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface ChatBubbleProps {
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  timestamp?: string | null;
  failed?: boolean;
  actions?: ReactNode;
  className?: string;
}

/** A single conversation turn. Assistant bubbles stream token-by-token. */
export function ChatBubble({
  role,
  content,
  streaming = false,
  timestamp,
  failed = false,
  actions,
  className,
}: ChatBubbleProps): React.JSX.Element {
  const isUser = role === "user";

  return (
    <div
      className={cn(
        "flex w-full animate-fade flex-col gap-1.5",
        isUser ? "items-end" : "items-start",
        className,
      )}
    >
      <div
        className={cn(
          "relative max-w-[85%] rounded-3xl px-4 py-3 text-[0.95rem] leading-relaxed break-words",
          isUser
            ? "rounded-br-lg bg-gradient-to-br from-saathi-500 to-saathi-700 text-white shadow-[0_12px_30px_-18px_rgba(109,93,252,0.9)]"
            : "rounded-bl-lg border border-line bg-surface-2/90 text-ink",
          failed && !isUser && "border-rose-500/40 bg-rose-500/10 text-rose-200",
          !content && streaming && "min-w-[4.5rem]",
        )}
      >
        {content ? (
          <p className="whitespace-pre-wrap break-words">{content}</p>
        ) : streaming ? (
          <span className="flex items-center gap-1 py-1" aria-label="Saathi is typing">
            {[0, 1, 2].map((index) => (
              <span
                key={index}
                className="size-1.5 animate-bounce rounded-full bg-saathi-300"
                style={{ animationDelay: `${index * 140}ms`, animationDuration: "900ms" }}
              />
            ))}
          </span>
        ) : null}

        {streaming && content ? (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse rounded-full bg-saathi-400"
          />
        ) : null}
      </div>

      <div
        className={cn(
          "flex items-center gap-2 px-1 text-[0.7rem] text-ink-subtle",
          isUser ? "flex-row-reverse" : "flex-row",
        )}
      >
        {timestamp ? <time>{timestamp}</time> : null}
        {actions}
      </div>
    </div>
  );
}
