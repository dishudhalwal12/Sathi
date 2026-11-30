"use client";

import { Badge } from "@/components/ui/Badge";
import { useHealth, type HealthState } from "@/hooks/useHealth";
import { cn } from "@/lib/utils";

const LABELS: Record<HealthState, string> = {
  loading: "Connecting",
  online: "Online",
  degraded: "Warming up",
  offline: "Offline",
};

const TONES = {
  loading: "neutral",
  online: "success",
  degraded: "warning",
  offline: "danger",
} as const;

export interface StatusChipProps {
  className?: string;
  onRefresh?: () => void;
}

/** Small live backend-status pill driven by /api/health. */
export function StatusChip({ className, onRefresh }: StatusChipProps): React.JSX.Element {
  const { health, state, error, refresh } = useHealth();

  const detail =
    state === "online"
      ? `LLM ${health?.llm_configured ? "configured" : "not configured"} · STT ${
          health?.models_ready?.stt ? "ready" : "loading"
        } · TTS ${health?.models_ready?.tts ? "ready" : "loading"}`
      : (error ?? "Saathi's server is unreachable. Cached screens still work.");

  return (
    <button
      type="button"
      onClick={() => {
        refresh();
        onRefresh?.();
      }}
      title={detail}
      aria-label={`Backend status: ${LABELS[state]}. ${detail} Tap to re-check.`}
      className={cn(
        "group rounded-full transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0",
        className,
      )}
    >
      <span aria-live="polite" role="status">
        <Badge tone={TONES[state]} dot pulse={state === "loading" || state === "degraded"}>
          {LABELS[state]}
        </Badge>
      </span>
    </button>
  );
}
