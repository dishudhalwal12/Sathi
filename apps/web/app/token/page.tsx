"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  Ticket as TicketIcon,
  Users,
} from "lucide-react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { buttonStyles } from "@/components/ui/buttonStyles";
import { getCheckinStatus, isMockMode, listDemoDoctors } from "@/lib/data";
import { readStoredJson, STORAGE_KEYS } from "@/lib/storage";
import type { CheckinStatus, CheckinTicket } from "@/lib/types";
import { clamp, formatLongDate, formatWait, istDateString } from "@/lib/utils";

interface ViewState {
  status: CheckinStatus | null;
  error: string | null;
  loading: boolean;
  lastUpdated: number | null;
}

/** Read `?doctor=` without pulling the whole `useSearchParams` Suspense dance. */
function doctorFromUrl(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("doctor")?.trim() ?? "";
}

/** The clinic this browser last checked in at, if any. */
function doctorFromStorage(): string {
  if (typeof window === "undefined") return "";
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(STORAGE_KEYS.checkinPrefix)) {
        return key.slice(STORAGE_KEYS.checkinPrefix.length);
      }
    }
  } catch {
    /* private mode */
  }
  return "";
}

function etaLabel(waitMins: number): string {
  const at = new Date(Date.now() + Math.max(0, waitMins) * 60_000);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(at);
}

export default function TokenDeskPage(): React.JSX.Element {
  const [doctorId, setDoctorId] = useState("");
  const [resolved, setResolved] = useState(false);
  const [ticket, setTicket] = useState<CheckinTicket | null>(null);
  const [view, setView] = useState<ViewState>({
    status: null,
    error: null,
    loading: true,
    lastUpdated: null,
  });

  const ticketKey = `${STORAGE_KEYS.checkinPrefix}${doctorId}`;

  /* Resolve which clinic this page is about. `?doctor=` wins, then the last
     check-in this browser made, then the demo clinic in mock mode. */
  useEffect(() => {
    const fromUrl = doctorFromUrl();
    if (fromUrl) {
      setDoctorId(fromUrl);
      setResolved(true);
      return;
    }
    const stored = doctorFromStorage();
    if (stored) {
      setDoctorId(stored);
      setResolved(true);
      return;
    }
    if (isMockMode()) {
      setDoctorId(listDemoDoctors()[0]?.id ?? "");
    }
    setResolved(true);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!doctorId) {
      setView({ status: null, error: null, loading: false, lastUpdated: null });
      return;
    }
    try {
      const next = await getCheckinStatus(doctorId);
      setView({
        status: next,
        error: null,
        loading: false,
        lastUpdated: Date.now(),
      });
    } catch (caught) {
      setView((previous) => ({
        ...previous,
        error: caught instanceof Error ? caught.message : "This clinic could not be found.",
        loading: false,
      }));
    }
  }, [doctorId]);

  useEffect(() => {
    if (!doctorId) return;

    const stored = readStoredJson<CheckinTicket>(`${STORAGE_KEYS.checkinPrefix}${doctorId}`);
    setTicket(stored?.booking?.booking_date === istDateString() ? stored : null);

    void refresh();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refresh();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [doctorId, refresh]);

  const status = view.status;
  const tokenNumber = ticket?.token_number ?? null;

  const waitingAhead = useMemo(() => {
    if (!status || tokenNumber === null) return null;
    return Math.max(0, tokenNumber - status.current_serving_token - 1);
  }, [status, tokenNumber]);

  const myWait = useMemo(() => {
    if (!status || tokenNumber === null) return null;
    if (waitingAhead === null) return null;
    return waitingAhead * status.doctor.avg_consult_minutes;
  }, [status, tokenNumber, waitingAhead]);

  const isMyTurn =
    status !== null && tokenNumber !== null && status.current_serving_token >= tokenNumber;

  const progress = useMemo(() => {
    if (!status || tokenNumber === null || tokenNumber <= 0) return 0;
    return clamp((status.current_serving_token / tokenNumber) * 100, 0, 100);
  }, [status, tokenNumber]);

  /* ---------------------------------------------------------------------- */

  if (!resolved) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas">
        <div className="flex items-center gap-3">
          <BrandMark />
          <Wordmark />
          <RefreshCw className="size-4 animate-spin text-ink-faint" aria-hidden="true" />
        </div>
      </div>
    );
  }

  const header = (
    <header className="border-b border-line bg-canvas/85 backdrop-blur">
      <div className="mx-auto flex h-[68px] max-w-3xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Saathi home">
          <BrandMark />
          <Wordmark />
        </Link>
        <div className="flex items-center gap-2">
          <Pill tone="outline" dot pulse>
            Live queue
          </Pill>
          <Link
            href="/patient"
            className="hidden rounded-full px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink sm:inline-flex"
          >
            Talk to Saathi
          </Link>
        </div>
      </div>
    </header>
  );

  /* No clinic resolved — offer the demo clinics. */
  if (!doctorId) {
    const demo = listDemoDoctors();
    return (
      <div className="min-h-dvh bg-canvas">
        {header}
        <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
          <p className="micro-text text-ink-muted">Token desk</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-[-0.03em]">
            Which clinic are you at?
          </h1>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-ink-muted">
            Open this page from your check-in ticket, or pick a clinic below to see the live queue.
          </p>

          <div className="mt-8 space-y-2">
            {demo.length > 0 ? (
              demo.map((doctor) => (
                <Link
                  key={doctor.id}
                  href={`/token?doctor=${doctor.id}`}
                  className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-paper p-4 transition-colors hover:border-line-strong"
                >
                  <span>
                    <span className="block text-[15px] font-medium">{doctor.full_name}</span>
                    <span className="mt-0.5 block text-[12px] text-ink-muted">
                      {doctor.clinic_name} · {doctor.specialization}
                    </span>
                  </span>
                  <ArrowRight className="size-4 text-ink-faint" strokeWidth={1.7} aria-hidden="true" />
                </Link>
              ))
            ) : (
              <Card className="p-6 text-center">
                <p className="text-[14px] text-ink-muted">
                  No clinic selected. Scan the QR poster at the reception, or check in from the
                  clinic&rsquo;s link.
                </p>
                <Link href="/patient" className={buttonStyles({ className: "mt-4" })}>
                  Talk to Saathi
                </Link>
              </Card>
            )}
          </div>

          <p className="mt-8 text-[12px] text-ink-faint">
            Tip: append <span className="font-mono">?doctor=&lt;clinic-id&gt;</span> to bookmark a
            clinic&rsquo;s queue.
          </p>
        </main>
      </div>
    );
  }

  if (view.loading && !status) {
    return (
      <div className="min-h-dvh bg-canvas">
        {header}
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-3 px-4 py-24">
          <RefreshCw className="size-5 animate-spin text-ink-faint" aria-hidden="true" />
          <p className="text-[13px] text-ink-muted">Finding your queue…</p>
        </div>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="min-h-dvh bg-canvas">
        {header}
        <main className="mx-auto w-full max-w-md px-4 py-16">
          <Card className="p-6 text-center">
            <p className="micro-text text-ink-muted">Token desk</p>
            <h1 className="mt-2 text-xl font-semibold">Clinic not found</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
              {view.error ?? "This token link is invalid or the clinic has moved."}
            </p>
            <Link href="/patient" className={buttonStyles({ className: "mt-5" })}>
              Talk to Saathi
            </Link>
          </Card>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas">
      {header}

      <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6">
        {/* Clinic line ---------------------------------------------------- */}
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-muted transition-colors hover:text-ink"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
          Saathi home
        </Link>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] sm:text-[28px]">
              {status.doctor.full_name}
            </h1>
            <p className="mt-1 inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-muted">
              <span>{status.doctor.clinic_name}</span>
              <span aria-hidden="true">·</span>
              <span>{status.doctor.specialization}</span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                {status.doctor.city}
              </span>
            </p>
          </div>
          <div className="text-right">
            <p className="micro-text text-ink-faint">Today</p>
            <p className="mt-1 text-[13px] font-medium">{formatLongDate(status.date)}</p>
          </div>
        </div>

        {/* Live board ----------------------------------------------------- */}
        <div className="mt-6 overflow-hidden rounded-[24px] border border-line bg-paper shadow-hairline">
          <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="p-6">
              <p className="micro-text text-ink-muted">Now serving</p>
              <p className="mt-3 flex items-baseline gap-2 font-serif text-[64px] leading-none tabular-nums text-ink">
                {status.current_serving_token > 0 ? status.current_serving_token : "—"}
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
                <Users className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                {status.estimated_wait_mins > 0
                  ? `Queue wait ≈ ${formatWait(status.estimated_wait_mins)}`
                  : "Queue is clear right now"}
              </p>
            </div>

            <div className="p-6">
              <p className="micro-text text-ink-muted">Your token</p>
              {tokenNumber !== null ? (
                <>
                  <p className="mt-3 flex items-baseline gap-2 font-serif text-[64px] leading-none tabular-nums text-ember">
                    {tokenNumber}
                  </p>
                  {isMyTurn ? (
                    <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-medium text-live">
                      <CheckCircle2 className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                      It&rsquo;s your turn — please go in
                    </p>
                  ) : (
                    <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-ink-muted">
                      <Clock className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                      {waitingAhead === null || myWait === null
                        ? "Waiting for an update"
                        : waitingAhead === 0
                          ? "You're next in line"
                          : `${waitingAhead} ahead · about ${formatWait(myWait)} → ~${etaLabel(myWait)}`}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className="mt-3 text-[15px] text-ink-muted">
                    No token saved on this device for today.
                  </p>
                  <Link
                    href={`/checkin/${doctorId}`}
                    className={buttonStyles({ size: "sm", className: "mt-3" })}
                  >
                    <TicketIcon className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                    Check in for a token
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Progress ----------------------------------------------------- */}
          {tokenNumber !== null ? (
            <div className="border-t border-line p-6">
              <div className="flex items-center justify-between text-[11px] text-ink-faint">
                <span>Now serving</span>
                <span>Your token</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface">
                <div
                  className="h-full rounded-full bg-ember transition-[width] duration-700 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-ink-muted">
                <span>{status.current_serving_token}</span>
                <span>{tokenNumber}</span>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas/60 px-6 py-4">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted">
              <RefreshCw className="size-3" strokeWidth={1.6} aria-hidden="true" />
              Updates every 10s
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void refresh()}
                className={buttonStyles({ variant: "outline", size: "sm" })}
              >
                <RefreshCw className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
                Refresh
              </button>
              <Link href="/patient" className={buttonStyles({ variant: "ghost", size: "sm" })}>
                Talk to Saathi
                <ArrowRight className="size-3.5" strokeWidth={1.7} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>

        <p className="mt-4 text-[11px] leading-relaxed text-ink-faint">
          {status.is_accepting_bookings
            ? `${status.doctor.clinic_name} is accepting walk-ins today, ${status.doctor.open_time}–${status.doctor.close_time}.`
            : `Walk-ins are paused${status.accepting_from ? ` until ${status.accepting_from}` : ""}. Your existing token is still valid.`}{" "}
          Estimates use about {status.doctor.avg_consult_minutes} min per patient.
        </p>
      </main>
    </div>
  );
}
