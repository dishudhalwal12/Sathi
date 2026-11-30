"use client";

import { Loader2, Mic, Square } from "lucide-react";

import { cn } from "@/lib/utils";
import type { RecorderState } from "@/hooks/useRecorder";

export type MicSize = "md" | "lg" | "xl";

const BUTTON_SIZE: Record<MicSize, string> = {
  md: "size-16",
  lg: "size-[5.25rem]",
  xl: "size-32 sm:size-36",
};

const ICON_SIZE: Record<MicSize, string> = {
  md: "size-7",
  lg: "size-9",
  xl: "size-12 sm:size-14",
};

export interface MicButtonProps {
  state: RecorderState;
  level?: number;
  size?: MicSize;
  label: string;
  hint?: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

/**
 * Large push-to-talk affordance. Idle: violet gradient orb with a glow.
 * Recording: pulsing rings that react to microphone loudness.
 * Processing: spinner (transcribing / thinking).
 */
export function MicButton({
  state,
  level = 0,
  size = "lg",
  label,
  hint,
  disabled = false,
  onClick,
  className,
}: MicButtonProps): React.JSX.Element {
  const recording = state === "recording";
  const busy = state === "requesting" || state === "processing";
  const clampedLevel = Math.max(0, Math.min(1, level));
  const scale = 1 + clampedLevel * 0.32;

  return (
    <div className={cn("relative flex flex-col items-center", className)}>
      <div className={cn("relative grid place-items-center", BUTTON_SIZE[size])}>
        {/* ambient glow */}
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-0 rounded-full bg-saathi-600/40 blur-2xl transition-opacity duration-500",
            recording ? "opacity-90" : "animate-glow opacity-60",
          )}
        />
        {/* loudness ring */}
        {recording ? (
          <>
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-saathi-300/50 transition-transform duration-100 ease-out"
              style={{ transform: `scale(${scale})`, opacity: 0.35 + clampedLevel * 0.5 }}
            />
            <span
              aria-hidden="true"
              className="absolute -inset-4 rounded-full border border-saathi-400/25 transition-transform duration-150"
              style={{ transform: `scale(${1 + clampedLevel * 0.18})` }}
            />
          </>
        ) : (
          <span
            aria-hidden="true"
            className="absolute -inset-2 rounded-full border border-saathi-400/20"
          />
        )}

        <button
          type="button"
          onClick={onClick}
          disabled={disabled || busy}
          aria-label={label}
          aria-pressed={recording}
          className={cn(
            "relative grid place-items-center rounded-full text-white transition-all duration-300",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-300 focus-visible:ring-offset-4 focus-visible:ring-offset-surface-0",
            "disabled:cursor-not-allowed disabled:opacity-90",
            recording
              ? "bg-gradient-to-br from-rose-400 to-rose-600 shadow-[0_0_55px_-8px_rgba(244,63,94,0.85)]"
              : "bg-gradient-to-br from-saathi-400 via-saathi-500 to-saathi-700 shadow-[0_0_60px_-10px_rgba(109,93,252,0.95)] hover:from-saathi-300 hover:to-saathi-600 active:scale-[0.97]",
            BUTTON_SIZE[size],
          )}
        >
          {busy ? (
            <Loader2 className={cn(ICON_SIZE[size], "animate-spin")} aria-hidden="true" />
          ) : recording ? (
            <Square
              className={cn(ICON_SIZE[size], "fill-current")}
              strokeWidth={2.4}
              aria-hidden="true"
            />
          ) : (
            <Mic className={ICON_SIZE[size]} strokeWidth={1.9} aria-hidden="true" />
          )}
        </button>
      </div>

      {hint ? (
        <p
          className={cn(
            "mt-4 max-w-[16rem] text-center text-sm leading-relaxed transition-colors",
            recording ? "text-rose-300" : "text-ink-muted",
          )}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
