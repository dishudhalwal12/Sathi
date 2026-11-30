"use client";

import { AudioWaveform, Mic, Volume2 } from "lucide-react";

import type { CallPhase } from "@/hooks/useVoiceCall";
import { cn } from "@/lib/utils";

const PHASE_LABEL: Record<CallPhase, string> = {
  idle: "Ask",
  connecting: "Connecting",
  listening: "Listening",
  transcribing: "Transcribing",
  thinking: "Thinking",
  speaking: "Speaking",
  ended: "Call again",
  error: "Try again",
};

const PHASE_ARIA: Record<CallPhase, string> = {
  idle: "Talk to Saathi — the microphone is hands-free during a call",
  connecting: "Connecting to Saathi",
  listening: "Saathi is listening — pause when you finish speaking",
  transcribing: "Saathi is transcribing your voice",
  thinking: "Saathi is thinking — tap to interrupt",
  speaking: "Saathi is speaking — tap to interrupt",
  ended: "Call ended — tap to call Saathi again",
  error: "Saathi could not connect — tap to try again",
};

function PhaseIcon({ phase }: { phase: CallPhase }): React.JSX.Element {
  switch (phase) {
    case "speaking":
      return <Volume2 className="size-7" strokeWidth={1.5} aria-hidden="true" />;
    case "thinking":
      return <AudioWaveform className="size-7" strokeWidth={1.5} aria-hidden="true" />;
    case "connecting":
      return (
        <span className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="size-1.5 animate-blink rounded-full bg-paper motion-reduce:animate-none"
              style={{ animationDelay: `${index * 180}ms` }}
            />
          ))}
        </span>
      );
    default:
      return <Mic className="size-7" strokeWidth={1.5} aria-hidden="true" />;
  }
}

export interface VoiceOrbProps {
  phase: CallPhase;
  onActivate: () => void;
  /** Live mic loudness (0–1) while recording; drives the breathing halo. */
  level?: number;
}

/**
 * The 180px charcoal orb. Rings only animate while a call is live, and the
 * whole thing is a real button with an accessible label per state.
 */
export function VoiceOrb({ phase, onActivate, level = 0 }: VoiceOrbProps): React.JSX.Element {
  const live =
    phase === "connecting" ||
    phase === "listening" ||
    phase === "transcribing" ||
    phase === "thinking" ||
    phase === "speaking";
  const micLevel = phase === "listening" ? Math.min(1, Math.max(0, level)) : 0;

  return (
    <div className="relative grid size-[180px] place-items-center">
      {phase === "listening" ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full border border-ink/25 transition-transform duration-100 ease-out motion-reduce:transition-none"
          style={{
            transform: `scale(${1 + micLevel * 0.16})`,
            opacity: 0.45 + micLevel * 0.4,
          }}
        />
      ) : null}

      {live ? (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0">
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              className="absolute inset-0 animate-ripple rounded-full border border-ink/20 motion-reduce:hidden"
              style={{ animationDelay: `${index * 1050}ms` }}
            />
          ))}
        </span>
      ) : null}

      <button
        type="button"
        onClick={onActivate}
        aria-label={PHASE_ARIA[phase]}
        className={cn(
          "relative grid size-[180px] place-items-center rounded-full bg-ink text-paper shadow-lift",
          "transition-transform duration-200 hover:scale-[1.015] active:scale-[0.99]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-4 focus-visible:ring-offset-paper",
          live && "motion-safe:animate-breathe",
        )}
      >
        <span className="flex flex-col items-center gap-2.5">
          <PhaseIcon phase={phase} />
          <span className="text-[15px] font-medium tracking-tight">{PHASE_LABEL[phase]}</span>
        </span>
      </button>
    </div>
  );
}
