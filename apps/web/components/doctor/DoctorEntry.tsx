"use client";

import Link from "next/link";
import { useId, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Clock,
  Stethoscope,
} from "lucide-react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextArea, TextInput } from "@/components/ui/Field";
import { Pill } from "@/components/ui/Pill";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { demoLoginDoctor, onboardDoctor } from "@/lib/data";
import type { BookingMode, Doctor, OnboardDoctorInput } from "@/lib/types";
import { cn } from "@/lib/utils";

const DEMO_CLINICS = [
  {
    mode: "TOKEN" as const,
    name: "Dr. Mahesh Sharma",
    clinic: "Sharma Family Clinic",
    specialization: "General Physician",
    city: "Jaipur",
    detail: "Walk-in token queue · 10 min consults",
    icon: Clock,
  },
  {
    mode: "APPOINTMENT" as const,
    name: "Dr. Nishant Kothari",
    clinic: "Kothari Dental Studio",
    specialization: "Dentist",
    city: "Jaipur",
    detail: "30-minute appointment slots",
    icon: CalendarDays,
  },
];

const SPECIALIZATIONS = [
  "General Physician",
  "Dentist",
  "Cardiologist",
  "Dermatologist",
  "Pediatrician",
];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const MODE_OPTIONS: ReadonlyArray<{ value: BookingMode; label: string; sublabel: string }> = [
  { value: "TOKEN", label: "Daily token queue", sublabel: "walk-ins" },
  { value: "APPOINTMENT", label: "Advance appointments", sublabel: "time slots" },
];

interface FormState {
  full_name: string;
  email: string;
  clinic_name: string;
  specialization: string;
  city: string;
  pincode: string;
  address: string;
  google_maps_url: string;
  consultation_fee: string;
  avg_consult_minutes: string;
  open_time: string;
  close_time: string;
  working_days: string[];
  booking_mode: BookingMode;
}

const EMPTY_FORM: FormState = {
  full_name: "",
  email: "",
  clinic_name: "",
  specialization: "General Physician",
  city: "Jaipur",
  pincode: "",
  address: "",
  google_maps_url: "",
  consultation_fee: "500",
  avg_consult_minutes: "15",
  open_time: "09:00",
  close_time: "18:00",
  working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  booking_mode: "TOKEN",
};

function validate(form: FormState): string | null {
  if (form.full_name.trim().length < 2) return "Enter the doctor's full name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return "Enter a valid email address.";
  if (form.clinic_name.trim().length < 2) return "Enter the clinic name.";
  if (form.city.trim().length < 2) return "Enter the city.";
  if (!/^\d{6}$/.test(form.pincode.trim())) return "Enter a 6-digit pincode.";
  if (form.address.trim().length < 8) return "Enter the clinic address.";
  const fee = Number(form.consultation_fee);
  if (!Number.isFinite(fee) || fee < 0) return "Enter a valid consultation fee.";
  const avg = Number(form.avg_consult_minutes);
  if (!Number.isFinite(avg) || avg < 5 || avg > 120) return "Average consult should be 5–120 minutes.";
  if (form.close_time <= form.open_time) return "Closing time must be after opening time.";
  if (form.working_days.length === 0) return "Choose at least one working day.";
  return null;
}

export interface DoctorEntryProps {
  onSignedIn: (doctor: Doctor) => void;
}

/** /doctor entry: one-click demo clinics on the left, clinic setup on the right. */
export function DoctorEntry({ onSignedIn }: DoctorEntryProps): React.JSX.Element {
  const formId = useId();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<BookingMode | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setError(null);
  };

  const loginDemo = async (mode: BookingMode): Promise<void> => {
    setBusyMode(mode);
    setError(null);
    try {
      const doctor = await demoLoginDoctor(mode);
      onSignedIn(doctor);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the demo clinic.");
    } finally {
      setBusyMode(null);
    }
  };

  const toggleDay = (day: string): void => {
    setForm((previous) => ({
      ...previous,
      working_days: previous.working_days.includes(day)
        ? previous.working_days.filter((entry) => entry !== day)
        : [...previous.working_days, day],
    }));
    setError(null);
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const problem = validate(form);
    if (problem) {
      setError(problem);
      return;
    }

    const input: OnboardDoctorInput = {
      full_name: form.full_name.trim(),
      email: form.email.trim(),
      clinic_name: form.clinic_name.trim(),
      specialization: form.specialization,
      city: form.city.trim(),
      pincode: form.pincode.trim(),
      address: form.address.trim(),
      google_maps_url: form.google_maps_url.trim() || null,
      consultation_fee: Number(form.consultation_fee),
      booking_mode: form.booking_mode,
      working_days: form.working_days,
      open_time: form.open_time,
      close_time: form.close_time,
      avg_consult_minutes: Number(form.avg_consult_minutes),
    };

    setSubmitting(true);
    setError(null);
    try {
      const doctor = await onboardDoctor(input);
      onSignedIn(doctor);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the clinic.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="safe-top sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between px-4 sm:px-6">
          <span className="flex items-center gap-2.5">
            <BrandMark />
            <Wordmark />
            <Pill tone="neutral" className="ml-0.5">
              Clinic
            </Pill>
          </span>
          <Link
            href="/patient"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Patient view
            <ArrowUpRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mb-7 max-w-2xl">
          <p className="micro-text text-ink-muted">Clinic workspace</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
            Run the clinic, not the queue.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            Open a demo clinic in one click, or set up your own. Your queue, appointments and AI
            call transcripts stay in one place.
          </p>
        </div>

        {error ? (
          <p role="alert" className="mb-5 rounded-xl bg-alert-soft px-4 py-3 text-sm text-alert">
            {error}
          </p>
        ) : null}

        <div className="grid gap-5 lg:grid-cols-[0.92fr_1.08fr] lg:items-start">
          <Card className="p-5 sm:p-6">
            <div className="mb-1 flex items-center gap-2">
              <Stethoscope className="size-4 text-ink-muted" strokeWidth={1.6} aria-hidden="true" />
              <p className="micro-text text-ink-muted">One-click demo clinics</p>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
              Seeded with today&apos;s patients, transcripts and a live queue. No password.
            </p>

            <div className="mt-5 space-y-3">
              {DEMO_CLINICS.map((clinic) => {
                const Icon = clinic.icon;
                const busy = busyMode === clinic.mode;
                return (
                  <button
                    key={clinic.mode}
                    type="button"
                    onClick={() => void loginDemo(clinic.mode)}
                    disabled={busyMode !== null}
                    className={cn(
                      "group flex w-full items-center gap-4 rounded-xl border border-line bg-paper p-4 text-left transition-colors",
                      "hover:border-line-strong hover:bg-surface/70",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
                      "disabled:pointer-events-none disabled:opacity-60",
                    )}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface text-ink">
                      <Icon className="size-[18px]" strokeWidth={1.6} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-ink">{clinic.name}</span>
                        <Pill tone={clinic.mode === "TOKEN" ? "wait" : "info"}>
                          {clinic.mode === "TOKEN" ? "Token queue" : "Appointments"}
                        </Pill>
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-ink-muted">
                        {clinic.clinic} · {clinic.specialization} · {clinic.city}
                      </span>
                      <span className="mt-1 block text-[11px] text-ink-faint">{clinic.detail}</span>
                    </span>
                    {busy ? (
                      <Spinner />
                    ) : (
                      <ArrowRight
                        className="size-4 shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-5 rounded-xl border border-line bg-surface/60 p-3.5">
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Demo clinics are seeded locally. The live backend uses the same dashboard contract
                — switch with <code className="font-mono">?mock=0</code>.
              </p>
            </div>
          </Card>

          <Card className="p-5 sm:p-6">
            <p className="micro-text text-ink-muted">Register a new clinic</p>
            <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Doctor name" htmlFor={`${formId}-name`}>
                  <TextInput
                    id={`${formId}-name`}
                    value={form.full_name}
                    onChange={(event) => set("full_name", event.target.value)}
                    autoComplete="name"
                    placeholder="Dr. Ananya Rao"
                    disabled={submitting}
                  />
                </Field>
                <Field label="Email" htmlFor={`${formId}-email`}>
                  <TextInput
                    id={`${formId}-email`}
                    type="email"
                    value={form.email}
                    onChange={(event) => set("email", event.target.value)}
                    autoComplete="email"
                    placeholder="doctor@clinic.in"
                    disabled={submitting}
                  />
                </Field>
                <Field label="Clinic name" htmlFor={`${formId}-clinic`}>
                  <TextInput
                    id={`${formId}-clinic`}
                    value={form.clinic_name}
                    onChange={(event) => set("clinic_name", event.target.value)}
                    placeholder="Rao Family Clinic"
                    disabled={submitting}
                  />
                </Field>
                <Field label="Specialization" htmlFor={`${formId}-specialization`}>
                  <select
                    id={`${formId}-specialization`}
                    value={form.specialization}
                    onChange={(event) => set("specialization", event.target.value)}
                    disabled={submitting}
                    className="h-11 w-full rounded-xl border border-line bg-paper px-3 text-sm text-ink focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10"
                  >
                    {SPECIALIZATIONS.map((specialization) => (
                      <option key={specialization} value={specialization}>
                        {specialization}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="City" htmlFor={`${formId}-city`}>
                  <TextInput
                    id={`${formId}-city`}
                    value={form.city}
                    onChange={(event) => set("city", event.target.value)}
                    placeholder="Jaipur"
                    disabled={submitting}
                  />
                </Field>
                <Field label="Pincode" htmlFor={`${formId}-pincode`}>
                  <TextInput
                    id={`${formId}-pincode`}
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pincode}
                    onChange={(event) => set("pincode", event.target.value.replace(/\D/g, ""))}
                    placeholder="302001"
                    disabled={submitting}
                  />
                </Field>
              </div>

              <Field label="Clinic address" htmlFor={`${formId}-address`}>
                <TextArea
                  id={`${formId}-address`}
                  value={form.address}
                  onChange={(event) => set("address", event.target.value)}
                  placeholder="Street, landmark, area"
                  className="min-h-20"
                  disabled={submitting}
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Google Maps URL" htmlFor={`${formId}-maps`} hint="Optional">
                  <TextInput
                    id={`${formId}-maps`}
                    value={form.google_maps_url}
                    onChange={(event) => set("google_maps_url", event.target.value)}
                    placeholder="https://maps.google.com/…"
                    disabled={submitting}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-4">
                  <Field label="Fee (₹)" htmlFor={`${formId}-fee`}>
                    <TextInput
                      id={`${formId}-fee`}
                      type="number"
                      min={0}
                      value={form.consultation_fee}
                      onChange={(event) => set("consultation_fee", event.target.value)}
                      disabled={submitting}
                    />
                  </Field>
                  <Field label="Avg consult" htmlFor={`${formId}-avg`} hint="minutes">
                    <TextInput
                      id={`${formId}-avg`}
                      type="number"
                      min={5}
                      max={120}
                      value={form.avg_consult_minutes}
                      onChange={(event) => set("avg_consult_minutes", event.target.value)}
                      disabled={submitting}
                    />
                  </Field>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Opens" htmlFor={`${formId}-open`}>
                  <TextInput
                    id={`${formId}-open`}
                    type="time"
                    value={form.open_time}
                    onChange={(event) => set("open_time", event.target.value)}
                    disabled={submitting}
                  />
                </Field>
                <Field label="Closes" htmlFor={`${formId}-close`}>
                  <TextInput
                    id={`${formId}-close`}
                    type="time"
                    value={form.close_time}
                    onChange={(event) => set("close_time", event.target.value)}
                    disabled={submitting}
                  />
                </Field>
              </div>

              <div>
                <p className="text-[13px] font-medium text-ink-secondary">Working days</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {DAYS.map((day) => {
                    const active = form.working_days.includes(day);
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

              <div>
                <p className="mb-1.5 text-[13px] font-medium text-ink-secondary">Booking mode</p>
                <SegmentedControl
                  options={MODE_OPTIONS}
                  value={form.booking_mode}
                  onChange={(mode) => set("booking_mode", mode)}
                  label="Booking mode"
                />
              </div>

              <Button type="submit" size="lg" className="w-full" loading={submitting}>
                {submitting ? "Creating clinic…" : "Create clinic workspace"}
                {!submitting ? (
                  <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
                ) : null}
              </Button>

              <p className="text-center text-[11px] leading-relaxed text-ink-muted">
                Demo setup — no card, no password. Your SAATHI IDs and transcripts stay on this
                device until the live backend is connected.
              </p>
            </form>
          </Card>
        </div>
      </main>
    </div>
  );
}
