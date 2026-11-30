"use client";

import { Phone, X } from "lucide-react";

import { Button } from "@/components/ui/Button";

export interface EmergencyNoticeProps {
  visible: boolean;
  message: string;
  dial: string;
  onDismiss: () => void;
}

/** Fail-safe medical notice. Never hidden behind a toast, never auto-dismissed. */
export function EmergencyNotice({
  visible,
  message,
  dial,
  onDismiss,
}: EmergencyNoticeProps): React.JSX.Element | null {
  if (!visible) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="animate-rise mt-6 rounded-xl border border-alert/25 bg-alert-soft p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-alert text-paper">
            <Phone className="size-4" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold text-alert">This sounds like an emergency</p>
            <p className="mt-1 text-[13px] leading-relaxed text-alert/90">{message}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-alert/90">
              Call <strong>108</strong> or <strong>112</strong>, or go to the nearest emergency
              department now. Saathi cannot book an appointment for this.
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onDismiss}
          aria-label="Dismiss emergency notice"
          className="-mr-1 -mt-1 shrink-0 text-alert hover:bg-alert/10"
        >
          <X className="size-4" strokeWidth={1.6} aria-hidden="true" />
        </Button>
      </div>
      <a
        href={`tel:${dial}`}
        className="mt-3 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-alert px-4 text-sm font-medium text-paper transition-colors hover:bg-alert/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-alert focus-visible:ring-offset-2 focus-visible:ring-offset-alert-soft"
      >
        <Phone className="size-4" strokeWidth={1.6} aria-hidden="true" />
        Call {dial}
      </a>
    </div>
  );
}
