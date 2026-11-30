"use client";

import Link from "next/link";
import { ArrowUpRight, LogOut, RefreshCw } from "lucide-react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { ModePill } from "@/components/doctor/DoctorPills";
import { Button } from "@/components/ui/Button";
import { Pill } from "@/components/ui/Pill";
import type { Doctor } from "@/lib/types";
import { cn, formatLongDate, greetingForNow } from "@/lib/utils";

export interface DoctorTopbarProps {
  doctor: Doctor;
  busy: boolean;
  refreshing: boolean;
  onToggleAvailability: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
}

export function DoctorMobileHeader({ onSignOut }: { onSignOut: () => void }): React.JSX.Element {
  return (
    <header className="safe-top flex h-[60px] items-center justify-between border-b border-line bg-canvas px-4 lg:hidden">
      <span className="flex items-center gap-2.5">
        <BrandMark />
        <Wordmark />
        <Pill tone="neutral">Clinic</Pill>
      </span>
      <span className="flex items-center gap-1">
        <Link
          href="/patient"
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          Patient
          <ArrowUpRight className="size-3" strokeWidth={1.6} aria-hidden="true" />
        </Link>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out of the clinic workspace"
          className="grid size-9 place-items-center rounded-full text-ink-secondary hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          <LogOut className="size-4" strokeWidth={1.6} aria-hidden="true" />
        </button>
      </span>
    </header>
  );
}

export function DoctorTopbar({
  doctor,
  busy,
  refreshing,
  onToggleAvailability,
  onRefresh,
  onSignOut,
}: DoctorTopbarProps): React.JSX.Element {
  const firstName = doctor.full_name.replace(/^Dr\.?\s*/i, "");

  return (
    <div className="flex flex-col gap-4 px-4 pb-4 pt-5 sm:px-6 lg:flex-row lg:items-start lg:justify-between lg:pb-5 lg:pt-6">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <p className="micro-text text-ink-muted">{formatLongDate()}</p>
          <ModePill mode={doctor.booking_mode} />
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
          {greetingForNow()}, Dr. {firstName}
        </h1>
        <p className="mt-1 text-[13px] text-ink-secondary">
          {doctor.clinic_name} · {doctor.city} · {doctor.specialization}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh clinic data"
          title="Refresh now"
          className="grid size-9 place-items-center rounded-full border border-line bg-paper text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50"
        >
          <RefreshCw
            className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")}
            strokeWidth={1.6}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={doctor.is_accepting_bookings}
          onClick={onToggleAvailability}
          disabled={busy}
          className={cn(
            "inline-flex h-9 items-center gap-2.5 rounded-full border px-3 text-[12px] font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
            doctor.is_accepting_bookings
              ? "border-live/20 bg-live-soft text-live"
              : "border-line bg-surface text-ink-secondary",
            "disabled:opacity-60",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "relative h-4 w-7 rounded-full transition-colors",
              doctor.is_accepting_bookings ? "bg-live" : "bg-line-strong",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-3 rounded-full bg-paper transition-[left]",
                doctor.is_accepting_bookings ? "left-3.5" : "left-0.5",
              )}
            />
          </span>
          {doctor.is_accepting_bookings ? "Accepting bookings" : "Bookings paused"}
        </button>

        <Button
          variant="ghost"
          size="icon"
          onClick={onSignOut}
          aria-label="Sign out of the clinic workspace"
          title="Sign out"
          className="hidden lg:grid"
        >
          <LogOut className="size-4" strokeWidth={1.6} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
