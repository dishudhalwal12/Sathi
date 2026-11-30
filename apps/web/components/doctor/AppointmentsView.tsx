"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Pill } from "@/components/ui/Pill";
import { useAppointments } from "@/hooks/useAppointments";
import type { Doctor } from "@/lib/types";
import {
  addDaysToIso,
  cn,
  formatLongDate,
  formatSlotTime,
  istDateString,
} from "@/lib/utils";

export interface AppointmentsViewProps {
  doctor: Doctor;
  onOpenQueue: () => void;
}

export function AppointmentsView({ doctor, onOpenQueue }: AppointmentsViewProps): React.JSX.Element {
  const [date, setDate] = useState(() => istDateString());
  const { data, loading, error, refresh } = useAppointments(doctor.id, date);
  const today = istDateString();
  const isTokenClinic = doctor.booking_mode === "TOKEN";

  if (isTokenClinic) {
    return (
      <Card className="p-6 sm:p-8">
        <span className="grid size-11 place-items-center rounded-xl bg-surface text-ink">
          <Clock className="size-5" strokeWidth={1.6} aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-lg font-semibold tracking-tight text-ink">
          This clinic runs a daily token queue
        </h2>
        <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-secondary">
          Patients join today&apos;s queue from the voice reception or the walk-in QR poster.
          Appointment slots are only used by clinics in appointment mode.
        </p>
        <Button className="mt-5" onClick={onOpenQueue}>
          Open the live queue
        </Button>
      </Card>
    );
  }

  const slots = data?.slots ?? [];
  const booked = slots.filter((slot) => slot.status === "booked").length;

  return (
    <div className="space-y-4">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="micro-text text-ink-muted">Appointments</p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
              {formatLongDate(date)}
            </h2>
            <p className="mt-1 text-[12px] text-ink-muted">
              {booked} booked · {Math.max(0, slots.length - booked)} open ·{" "}
              {doctor.avg_consult_minutes} min per consult
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="icon"
              onClick={() => setDate(addDaysToIso(date, -1))}
              aria-label="Previous day"
            >
              <ChevronLeft className="size-4" strokeWidth={1.6} aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDate(today)}
              disabled={date === today}
            >
              Today
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => setDate(addDaysToIso(date, 1))}
              aria-label="Next day"
            >
              <ChevronRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            {doctor.open_time}–{doctor.close_time}
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
            Working days: {doctor.working_days.join(", ")}
          </span>
        </div>
      </Card>

      {error ? (
        <Card className="p-5">
          <p role="alert" className="text-sm text-alert">
            {error}
          </p>
          <Button variant="outline" className="mt-3" onClick={() => void refresh()}>
            Try again
          </Button>
        </Card>
      ) : null}

      {loading && slots.length === 0 ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div
              key={index}
              className="h-[88px] animate-pulse rounded-xl border border-line bg-surface/60"
            />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <Card className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">No slots for this day</p>
          <p className="mt-1 text-[12px] text-ink-muted">
            Check the clinic working days or choose another date.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {slots.map((slot) => {
            const isBooked = slot.status === "booked";
            const inProgress = slot.in_progress === true;
            return (
              <div
                key={slot.time}
                className={cn(
                  "rounded-xl border p-3.5 transition-colors",
                  inProgress
                    ? "border-live/25 bg-live-soft/50"
                    : isBooked
                      ? "border-line bg-paper"
                      : "border-dashed border-line bg-surface/40",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-serif text-[20px] leading-none text-ink">
                    {formatSlotTime(slot.time)}
                  </p>
                  <Pill tone={inProgress ? "live" : isBooked ? "wait" : "live"} dot={inProgress} pulse={inProgress}>
                    {inProgress ? "In chair" : isBooked ? "Booked" : "Open"}
                  </Pill>
                </div>
                <p className="mt-2 truncate text-[12px] text-ink-secondary">
                  {isBooked ? (slot.patient_name ?? "Reserved") : "Available slot"}
                </p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
