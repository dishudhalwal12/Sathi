"use client";

import Link from "next/link";
import { ChevronDown, Stethoscope, Volume2, VolumeX } from "lucide-react";

import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import type { Patient } from "@/lib/types";
import { initials } from "@/lib/utils";

export interface PatientHeaderProps {
  patient: Patient | null;
  muted: boolean;
  hydrated: boolean;
  onAccount: () => void;
  onToggleMute: () => void;
}

/** Minimal patient header: identity, mute and account switch. */
export function PatientHeader({
  patient,
  muted,
  hydrated,
  onAccount,
  onToggleMute,
}: PatientHeaderProps): React.JSX.Element {
  return (
    <header className="safe-top sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
      <h1 className="sr-only">Saathi — voice receptionist for clinics</h1>
      <div className="mx-auto flex h-[68px] w-full max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />

        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            href="/doctor"
            className="hidden items-center gap-1 rounded-full px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink md:inline-flex"
          >
            Doctor portal
            <ChevronDown className="size-3.5 -rotate-90" strokeWidth={1.6} aria-hidden="true" />
          </Link>
          <Link
            href="/doctor"
            aria-label="Open the doctor portal"
            title="Doctor portal"
            className="grid size-9 place-items-center rounded-full text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink md:hidden"
          >
            <Stethoscope className="size-[17px]" strokeWidth={1.6} aria-hidden="true" />
          </Link>

          {hydrated && patient ? (
            <button
              type="button"
              onClick={onAccount}
              className="flex items-center gap-2 rounded-full border border-line bg-paper py-1 pl-1 pr-2.5 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
              aria-label={`Account for ${patient.full_name}, ${patient.user_code}. Switch patient.`}
            >
              <span className="grid size-6 place-items-center rounded-full bg-pill text-[9px] font-medium text-ink">
                {initials(patient.full_name)}
              </span>
              <span className="hidden font-mono text-[11px] uppercase tracking-wide text-ink-secondary sm:inline">
                {patient.user_code}
              </span>
              <ChevronDown className="size-3.5 text-ink-faint" strokeWidth={1.6} aria-hidden="true" />
            </button>
          ) : hydrated ? (
            <button
              type="button"
              onClick={onAccount}
              className="rounded-full border border-line bg-paper px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            >
              Sign in
            </button>
          ) : null}

          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? "Unmute Saathi's voice" : "Mute Saathi's voice"}
            title={muted ? "Unmute voice replies" : "Mute voice replies"}
            className="text-ink-secondary"
          >
            {muted ? (
              <VolumeX className="size-[18px]" strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <Volume2 className="size-[18px]" strokeWidth={1.6} aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>
    </header>
  );
}
