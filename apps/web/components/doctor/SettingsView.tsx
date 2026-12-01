"use client";

import { useEffect, useState } from "react";
import { Check, Save } from "lucide-react";

import { AvailabilityCommand } from "@/components/doctor/AvailabilityCommand";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextInput } from "@/components/ui/Field";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { AvailabilityPatch, BookingMode, Doctor } from "@/lib/types";
import { cn } from "@/lib/utils";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const MODE_OPTIONS: ReadonlyArray<{ value: BookingMode; label: string; sublabel: string }> = [
  { value: "TOKEN", label: "Daily token queue", sublabel: "walk-ins" },
  { value: "APPOINTMENT", label: "Advance appointments", sublabel: "time slots" },
];

export interface SettingsViewProps {
  doctor: Doctor;
  busy: boolean;
  onSave: (patch: AvailabilityPatch) => Promise<Doctor | null>;
}

export function SettingsView({ doctor, busy, onSave }: SettingsViewProps): React.JSX.Element {
  const [openTime, setOpenTime] = useState(doctor.open_time);
  const [closeTime, setCloseTime] = useState(doctor.close_time);
  const [fee, setFee] = useState(String(doctor.consultation_fee));
  const [avg, setAvg] = useState(String(doctor.avg_consult_minutes));
  const [mode, setMode] = useState<BookingMode>(doctor.booking_mode);
  const [days, setDays] = useState<string[]>(doctor.working_days);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  /**
   * Sync the form when the stored schedule itself changes — a voice command, a
   * colleague's edit, a reload — but not on every 5s poll, which would erase
   * whatever the doctor is typing.
   */
  const storedSchedule = [
    doctor.id,
    doctor.open_time,
    doctor.close_time,
    doctor.booking_mode,
    doctor.consultation_fee,
    doctor.avg_consult_minutes,
    doctor.working_days.join(","),
  ].join("|");

  useEffect(() => {
    setOpenTime(doctor.open_time);
    setCloseTime(doctor.close_time);
    setFee(String(doctor.consultation_fee));
    setAvg(String(doctor.avg_consult_minutes));
    setMode(doctor.booking_mode);
    setDays(doctor.working_days);
    setSaved(false);
    // Intentionally keyed on the stored values, not the object identity.
  }, [storedSchedule]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleDay = (day: string): void => {
    setDays((previous) =>
      previous.includes(day) ? previous.filter((entry) => entry !== day) : [...previous, day],
    );
    setSaved(false);
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setSaved(false);
    if (closeTime <= openTime) {
      setError("Closing time must be after opening time.");
      return;
    }
    const parsedFee = Number(fee);
    const parsedAvg = Number(avg);
    if (!Number.isFinite(parsedFee) || parsedFee < 0) {
      setError("Enter a valid consultation fee.");
      return;
    }
    if (!Number.isFinite(parsedAvg) || parsedAvg < 5 || parsedAvg > 120) {
      setError("Average consult should be 5–120 minutes.");
      return;
    }
    if (days.length === 0) {
      setError("Choose at least one working day.");
      return;
    }
    setError(null);

    const updated = await onSave({
      open_time: openTime,
      close_time: closeTime,
      consultation_fee: parsedFee,
      avg_consult_minutes: parsedAvg,
      booking_mode: mode,
      working_days: days,
    });
    if (updated) setSaved(true);
  };

  return (
    <div className="space-y-4">
      <AvailabilityCommand doctor={doctor} busy={busy} onSave={onSave} />

      <Card className="p-5 sm:p-6">
        <p className="micro-text text-ink-muted">Clinic settings</p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-ink">
          Hours, mode and consultation
        </h2>
        <p className="mt-1 text-[12px] text-ink-muted">
          These settings apply to new bookings from the next refresh. Existing queue entries are
          kept.
        </p>

        <form onSubmit={submit} className="mt-5 space-y-5" noValidate>
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-ink-secondary">Booking mode</p>
            <SegmentedControl
              options={MODE_OPTIONS}
              value={mode}
              onChange={(next) => {
                setMode(next);
                setSaved(false);
              }}
              label="Booking mode"
            />
            <p className="mt-1.5 text-[11px] text-ink-muted">
              Token clinics give same-day numbers. Appointment clinics open 30-minute slots.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Opens" htmlFor="settings-open">
              <TextInput
                id="settings-open"
                type="time"
                value={openTime}
                onChange={(event) => {
                  setOpenTime(event.target.value);
                  setSaved(false);
                }}
                disabled={busy}
              />
            </Field>
            <Field label="Closes" htmlFor="settings-close">
              <TextInput
                id="settings-close"
                type="time"
                value={closeTime}
                onChange={(event) => {
                  setCloseTime(event.target.value);
                  setSaved(false);
                }}
                disabled={busy}
              />
            </Field>
            <Field label="Consultation fee (₹)" htmlFor="settings-fee">
              <TextInput
                id="settings-fee"
                type="number"
                min={0}
                value={fee}
                onChange={(event) => {
                  setFee(event.target.value);
                  setSaved(false);
                }}
                disabled={busy}
              />
            </Field>
            <Field label="Average consult" htmlFor="settings-avg" hint="minutes">
              <TextInput
                id="settings-avg"
                type="number"
                min={5}
                max={120}
                value={avg}
                onChange={(event) => {
                  setAvg(event.target.value);
                  setSaved(false);
                }}
                disabled={busy}
              />
            </Field>
          </div>

          <div>
            <p className="text-[13px] font-medium text-ink-secondary">Working days</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DAYS.map((day) => {
                const active = days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    aria-pressed={active}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink",
                      active
                        ? "border-ink bg-ink text-paper"
                        : "border-line bg-paper text-ink-secondary hover:bg-surface",
                    )}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-alert-soft px-3 py-2 text-xs text-alert">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <Button type="submit" loading={busy} disabled={busy}>
              {!busy ? <Save className="size-4" strokeWidth={1.6} aria-hidden="true" /> : null}
              Save settings
            </Button>
            {saved ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-live">
                <Check className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                Saved
              </span>
            ) : null}
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <p className="micro-text text-ink-muted">Clinic identity</p>
        <dl className="mt-3 grid gap-x-6 gap-y-3 text-[12px] sm:grid-cols-2">
          <div>
            <dt className="text-ink-muted">Doctor</dt>
            <dd className="mt-0.5 text-ink">{doctor.full_name}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Specialization</dt>
            <dd className="mt-0.5 text-ink">{doctor.specialization}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Clinic</dt>
            <dd className="mt-0.5 text-ink">{doctor.clinic_name}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">Address</dt>
            <dd className="mt-0.5 text-ink">
              {doctor.address}, {doctor.city} {doctor.pincode}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
