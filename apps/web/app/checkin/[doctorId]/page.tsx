"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  MapPin,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextArea, TextInput } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Pill";
import { Spinner } from "@/components/ui/Spinner";
import { checkinPatient, getCheckinStatus } from "@/lib/data";
import {
  readStoredJson,
  removeStored,
  STORAGE_KEYS,
  writeStoredJson,
} from "@/lib/storage";
import type { CheckinStatus, CheckinTicket } from "@/lib/types";
import {
  formatBookingDate,
  formatSlotTime,
  formatWait,
  isValidPhone,
  normalizePhone,
  formatLongDate,
  istDateString,
} from "@/lib/utils";

interface Draft {
  full_name: string;
  phone: string;
  symptoms_summary: string;
}

const EMPTY_DRAFT: Draft = { full_name: "", phone: "", symptoms_summary: "" };

export default function CheckinPage(): React.JSX.Element {
  const params = useParams<{ doctorId: string }>();
  const doctorId = typeof params.doctorId === "string" ? params.doctorId : "";
  const ticketKey = `${STORAGE_KEYS.checkinPrefix}${doctorId}`;

  const [status, setStatus] = useState<CheckinStatus | null>(null);
  const [ticket, setTicket] = useState<CheckinTicket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    if (!doctorId) return;
    try {
      const next = await getCheckinStatus(doctorId);
      setStatus(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "This clinic could not be found.");
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    const stored = readStoredJson<CheckinTicket>(ticketKey);
    if (stored?.booking?.booking_date === istDateString()) {
      setTicket(stored);
    } else if (stored) {
      removeStored(ticketKey);
    }

    void refresh();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refresh();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [refresh, ticketKey]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setFormError(null);
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (draft.full_name.trim().length < 2) {
      setFormError("Enter your full name.");
      return;
    }
    if (!isValidPhone(draft.phone)) {
      setFormError("Enter a valid 10-digit mobile number.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const result = await checkinPatient(doctorId, {
        full_name: draft.full_name.trim(),
        phone: normalizePhone(draft.phone),
        symptoms_summary: draft.symptoms_summary.trim() || null,
      });
      setTicket(result);
      writeStoredJson(ticketKey, result);
      void refresh();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Could not check you in.");
    } finally {
      setSubmitting(false);
    }
  };

  const reset = (): void => {
    setTicket(null);
    removeStored(ticketKey);
    setDraft(EMPTY_DRAFT);
  };

  if (loading && !status) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas">
        <div className="flex items-center gap-3">
          <BrandMark />
          <Wordmark />
          <Spinner />
        </div>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="min-h-dvh bg-canvas">
        <CheckinHeader />
        <main className="mx-auto w-full max-w-md px-4 py-12">
          <Card className="p-6 text-center">
            <p className="micro-text text-ink-muted">Walk-in check-in</p>
            <h1 className="mt-2 text-xl font-semibold text-ink">Clinic not found</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
              {error ?? "This check-in link is invalid or the clinic has moved."}
            </p>
            <Link
              href="/patient"
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-sm font-medium text-paper"
            >
              Talk to Saathi
            </Link>
          </Card>
        </main>
      </div>
    );
  }

  const doctor = status.doctor;
  const tokenMode = doctor.booking_mode === "TOKEN";
  const current = status.current_serving_token;
  const ahead =
    ticket?.token_number !== null && ticket?.token_number !== undefined
      ? Math.max(0, ticket.token_number - current - 1)
      : null;
  const accepting = status.is_accepting_bookings;

  return (
    <div className="min-h-dvh bg-canvas">
      <CheckinHeader />

      <main className="mx-auto w-full max-w-md px-4 py-6 sm:py-10">
        <Card className="overflow-hidden">
          <div className="border-b border-line bg-surface/50 px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="micro-text text-ink-muted">{formatLongDate()}</p>
                <h1 className="mt-1.5 text-[17px] font-semibold tracking-tight text-ink">
                  {doctor.clinic_name}
                </h1>
                <p className="mt-0.5 text-[12px] text-ink-secondary">
                  {doctor.full_name} · {doctor.specialization}
                </p>
              </div>
              <Pill tone={accepting ? "live" : "wait"} dot pulse={accepting}>
                {accepting ? "Open" : "Paused"}
              </Pill>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Now serving {tokenMode ? `#${String(current || 0).padStart(2, "0")}` : "by slot"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                {doctor.address}
              </span>
            </div>
          </div>

          {ticket ? (
            <div className="animate-fade px-5 py-6">
              <div className="flex items-center gap-2">
                <span className="grid size-7 place-items-center rounded-full bg-live-soft text-live">
                  <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-sm font-medium text-ink">
                    {tokenMode ? "You're in the queue" : "Check-in confirmed"}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {tokenMode
                      ? "Keep this tab open for live updates."
                      : "Please arrive 10 minutes early."}
                  </p>
                </div>
              </div>

              <div className="mt-5 rounded-xl border border-line bg-surface/60 p-4 text-center">
                <p className="micro-text text-ink-muted">
                  {tokenMode ? "Your token" : "Your appointment"}
                </p>
                <p className="mt-2 font-serif text-[52px] leading-none text-ink">
                  {tokenMode
                    ? `#${String(ticket.token_number ?? 0).padStart(2, "0")}`
                    : formatSlotTime(ticket.booking.slot_time)}
                </p>
                <p className="mt-2 text-[12px] text-ink-secondary">
                  {formatBookingDate(ticket.booking.booking_date)} ·{" "}
                  {tokenMode
                    ? `about ${formatWait(ticket.estimated_wait_mins)} wait`
                    : "Scheduled appointment"}
                </p>
              </div>

              <div className="mt-4 rounded-xl border border-line p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="micro-text text-ink-muted">Your Saathi ID</p>
                  <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                    save this
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-lg tracking-[0.06em] text-ink">
                  {ticket.user_code}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                  Use it for instant voice follow-ups with Saathi.
                </p>
              </div>

              <div
                aria-live="polite"
                className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-surface px-3.5 py-3"
              >
                <div>
                  <p className="micro-text text-ink-muted">Now serving</p>
                  <p className="mt-1 font-serif text-[24px] leading-none text-ink">
                    {tokenMode ? `#${String(current || 0).padStart(2, "0")}` : "Live queue"}
                  </p>
                </div>
                <p className="text-right text-[11px] leading-relaxed text-ink-secondary">
                  {tokenMode && ahead !== null
                    ? ahead > 0
                      ? `${ahead} ${ahead === 1 ? "person" : "people"} ahead of you`
                      : "You're next"
                    : "Updates every 10 seconds"}
                </p>
              </div>

              {!accepting ? (
                <p className="mt-3 rounded-lg bg-alert-soft px-3 py-2 text-[11px] leading-relaxed text-alert">
                  The clinic has paused new walk-ins. Your existing token is still valid — please
                  speak to the reception.
                </p>
              ) : null}

              <div className="mt-5 flex flex-col gap-2">
                <Link
                  href="/patient"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-medium text-paper transition-colors hover:bg-ink/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                >
                  Talk to Saathi
                  <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-xl py-2 text-center text-[11px] font-medium text-ink-muted transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  Check in someone else
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4 px-5 py-6" noValidate>
              <div>
                <p className="micro-text text-ink-muted">Walk-in check-in</p>
                <h2 className="mt-1.5 text-[17px] font-semibold tracking-tight text-ink">
                  {accepting ? "Get your token" : "Walk-ins are paused"}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-muted">
                  {accepting
                    ? tokenMode
                      ? "No app or password. Your token appears on the next screen."
                      : "Enter your details to confirm a slot for today."
                    : `This clinic is not accepting new walk-ins right now. ${status.accepting_from ? `Next opening: ${status.accepting_from}.` : ""}`}
                </p>
              </div>

              <Field label="Full name" htmlFor="checkin-name">
                <TextInput
                  id="checkin-name"
                  value={draft.full_name}
                  onChange={(event) => set("full_name", event.target.value)}
                  autoComplete="name"
                  placeholder="Your full name"
                  disabled={submitting || !accepting}
                />
              </Field>

              <Field label="Mobile number" htmlFor="checkin-phone">
                <TextInput
                  id="checkin-phone"
                  type="tel"
                  inputMode="numeric"
                  value={draft.phone}
                  onChange={(event) => set("phone", event.target.value)}
                  autoComplete="tel-national"
                  placeholder="10-digit mobile number"
                  maxLength={13}
                  disabled={submitting || !accepting}
                />
              </Field>

              <Field label="Brief reason" htmlFor="checkin-reason" hint="Optional — helps the doctor prepare">
                <TextArea
                  id="checkin-reason"
                  value={draft.symptoms_summary}
                  onChange={(event) => set("symptoms_summary", event.target.value)}
                  placeholder="e.g. Bukhar, dant ka dard, follow-up"
                  className="min-h-20"
                  disabled={submitting || !accepting}
                />
              </Field>

              {formError ? (
                <p role="alert" className="rounded-lg bg-alert-soft px-3 py-2 text-xs text-alert">
                  {formError}
                </p>
              ) : null}

              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={submitting}
                disabled={!accepting}
              >
                {tokenMode ? "Get token number" : "Confirm check-in"}
                {!submitting && accepting ? (
                  <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
                ) : null}
              </Button>

              <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-muted">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                Your number is only used for this visit. Transcripts auto-delete after 30 days.
              </p>
            </form>
          )}
        </Card>

        <div className="mt-3 flex items-center justify-between px-1 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw className="size-3" strokeWidth={1.6} aria-hidden="true" />
            Live queue updates every 10s
          </span>
          <Link
            href="/patient"
            className="inline-flex items-center gap-1 font-medium text-ink-secondary hover:text-ink"
          >
            <ArrowLeft className="size-3" strokeWidth={1.6} aria-hidden="true" />
            Saathi home
          </Link>
        </div>
      </main>
    </div>
  );
}

function CheckinHeader(): React.JSX.Element {
  return (
    <header className="safe-top border-b border-line bg-canvas">
      <div className="mx-auto flex h-[60px] w-full max-w-md items-center justify-between px-4">
        <span className="flex items-center gap-2.5">
          <BrandMark />
          <Wordmark />
        </span>
        <span className="micro-text text-ink-muted">Walk-in check-in</span>
      </div>
    </header>
  );
}
