"use client";

import { ArrowRight, CheckCircle2 } from "lucide-react";

import { EmergencyPill, SourcePill, StatusPill } from "@/components/doctor/DoctorPills";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import type { DoctorDashboard, QueueEntry } from "@/lib/types";
import { cn, formatDuration, formatSlotTime } from "@/lib/utils";

function tokenLabel(entry: QueueEntry): string {
  return entry.booking.token_number !== null
    ? `#${String(entry.booking.token_number).padStart(2, "0")}`
    : formatSlotTime(entry.booking.slot_time);
}

function TokenTimer({ startedAt }: { startedAt: string }): React.JSX.Element {
  const seconds = useElapsedSeconds(startedAt);
  return (
    <span className="font-mono text-xl tabular-nums text-ink">{formatDuration(seconds * 1000)}</span>
  );
}

export interface LiveQueueProps {
  data: DoctorDashboard;
  busy: boolean;
  onCallNext: () => void;
}

export function LiveQueue({ data, busy, onCallNext }: LiveQueueProps): React.JSX.Element {
  const { doctor, now_serving: current, queue, kpis } = data;
  const tokenMode = doctor.booking_mode === "TOKEN";
  const next = queue.find((entry) => entry.booking.status === "CONFIRMED") ?? null;
  const startedAt =
    current?.booking.called_at ?? current?.booking.checked_in_at ?? current?.booking.booked_at ?? null;

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="micro-text text-ink-muted">{current ? "Now serving" : "Queue status"}</p>
              {current ? (
                <Pill tone="live" dot pulse>
                  In chair
                </Pill>
              ) : (
                <Pill tone="neutral" dot>
                  All caught up
                </Pill>
              )}
            </div>

            {current ? (
              <>
                <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2">
                  <p className="font-serif text-[46px] leading-none text-ink">
                    {tokenMode
                      ? tokenLabel(current)
                      : formatSlotTime(current.booking.slot_time)}
                  </p>
                  <div className="pb-1">
                    <p className="text-[15px] font-medium text-ink">{current.patient.full_name}</p>
                    <p className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
                      {current.patient.user_code}
                    </p>
                  </div>
                </div>
                <p className="mt-2 max-w-md text-[12px] leading-relaxed text-ink-secondary">
                  {current.booking.symptoms_summary ?? "No symptoms captured."}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <SourcePill source={current.booking.source} />
                  {current.emergency_triggered ? <EmergencyPill /> : null}
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 font-serif text-[34px] leading-none text-ink">No one in the chair</p>
                <p className="mt-2 max-w-sm text-[12px] leading-relaxed text-ink-secondary">
                  {next
                    ? `${next.patient.full_name} is next in the ${tokenMode ? "queue" : "schedule"}.`
                    : "Everyone has been seen. New bookings will appear here automatically."}
                </p>
              </>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-start gap-3 sm:items-end">
            {current && startedAt ? (
              <div className="sm:text-right">
                <p className="micro-text text-ink-muted">Time in chair</p>
                <TokenTimer startedAt={startedAt} />
              </div>
            ) : null}
            <Button
              onClick={onCallNext}
              loading={busy}
              disabled={!next}
              size="lg"
              className="min-w-[10.5rem]"
            >
              {next
                ? tokenMode
                  ? "Call next token"
                  : "Call next patient"
                : "Queue complete"}
              {next && !busy ? (
                <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
              ) : null}
            </Button>
            <p className="text-[11px] text-ink-muted">
              {next
                ? `Up next: ${next.patient.full_name}${tokenMode ? ` · ${tokenLabel(next)}` : ""}`
                : `${kpis.completed_count} seen today`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface/60 px-5 py-3 text-[11px] text-ink-muted sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            {kpis.completed_count} completed · {kpis.cancelled_count} cancelled
          </span>
          <span>
            Average consult {doctor.avg_consult_minutes} min · {kpis.estimated_wait_mins} min
            estimated wait
          </span>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2">
            <p className="micro-text text-ink-muted">Today&apos;s queue</p>
            <span className="rounded-full bg-surface px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
              {queue.length}
            </span>
          </div>
          <p className="text-[11px] text-ink-muted">Auto-refreshes every 5 seconds</p>
        </div>

        {queue.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-ink">No patients in today&apos;s queue</p>
            <p className="mt-1 text-[12px] text-ink-muted">
              Online voice bookings and walk-in QR check-ins will appear here.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-line">
                    <th className="micro-text px-5 py-2.5 font-normal text-ink-muted sm:px-6">
                      Patient
                    </th>
                    <th className="micro-text px-3 py-2.5 font-normal text-ink-muted">
                      {tokenMode ? "Token" : "Slot"}
                    </th>
                    <th className="micro-text px-3 py-2.5 font-normal text-ink-muted">Source</th>
                    <th className="micro-text px-3 py-2.5 font-normal text-ink-muted">Symptoms</th>
                    <th className="micro-text px-5 py-2.5 font-normal text-ink-muted sm:px-6">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {queue.map((entry) => (
                    <tr
                      key={entry.booking.id}
                      className={cn(
                        "border-b border-line/70 last:border-0",
                        entry.booking.status === "IN_PROGRESS" && "bg-surface/60",
                        entry.booking.status === "CANCELLED" && "opacity-60",
                      )}
                    >
                      <td className="px-5 py-3 sm:px-6">
                        <p className="text-[13px] font-medium text-ink">{entry.patient.full_name}</p>
                        <p className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                          {entry.patient.user_code}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[13px] tabular-nums text-ink">
                        {tokenLabel(entry)}
                      </td>
                      <td className="px-3 py-3">
                        <SourcePill source={entry.booking.source} />
                      </td>
                      <td className="max-w-[15rem] px-3 py-3">
                        <p className="line-clamp-2 text-[12px] leading-snug text-ink-secondary">
                          {entry.booking.symptoms_summary ?? "—"}
                        </p>
                        {entry.emergency_triggered ? (
                          <div className="mt-1">
                            <EmergencyPill />
                          </div>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 sm:px-6">
                        <div className="flex flex-col items-start gap-1">
                          <StatusPill status={entry.booking.status} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-line sm:hidden">
              {queue.map((entry) => (
                <li key={entry.booking.id} className="px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink">
                        {entry.patient.full_name}
                      </p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-ink-muted">
                        {entry.patient.user_code}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-[15px] tabular-nums text-ink">
                        {tokenLabel(entry)}
                      </p>
                      <div className="mt-1">
                        <StatusPill status={entry.booking.status} />
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 text-[12px] leading-snug text-ink-secondary">
                    {entry.booking.symptoms_summary ?? "—"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <SourcePill source={entry.booking.source} />
                    {entry.emergency_triggered ? <EmergencyPill /> : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
