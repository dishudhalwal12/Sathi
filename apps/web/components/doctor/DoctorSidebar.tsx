"use client";

import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  LogOut,
  QrCode,
  SlidersHorizontal,
  Users,
} from "lucide-react";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { Pill } from "@/components/ui/Pill";
import type { Doctor } from "@/lib/types";
import { cn } from "@/lib/utils";

export type DoctorTab = "queue" | "appointments" | "patients" | "qr" | "settings";

export const DOCTOR_TABS: ReadonlyArray<{
  value: DoctorTab;
  label: string;
  shortLabel: string;
  icon: typeof Clock;
}> = [
  { value: "queue", label: "Live Queue", shortLabel: "Queue", icon: Clock },
  { value: "appointments", label: "Appointments", shortLabel: "Slots", icon: CalendarDays },
  { value: "patients", label: "Patients & Calls", shortLabel: "Patients", icon: Users },
  { value: "qr", label: "Walk-In QR", shortLabel: "QR", icon: QrCode },
  { value: "settings", label: "Clinic Settings", shortLabel: "Settings", icon: SlidersHorizontal },
];

export interface DoctorSidebarProps {
  doctor: Doctor;
  active: DoctorTab;
  queueCount: number;
  onChange: (tab: DoctorTab) => void;
  onSignOut: () => void;
}

export function DoctorSidebar({
  doctor,
  active,
  queueCount,
  onChange,
  onSignOut,
}: DoctorSidebarProps): React.JSX.Element {
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[220px] flex-col border-r border-line bg-canvas lg:flex">
      <div className="flex h-[68px] items-center gap-2.5 border-b border-line px-5">
        <BrandMark />
        <Wordmark />
        <Pill tone="neutral" className="ml-auto">
          Clinic
        </Pill>
      </div>

      <div className="px-5 pt-5">
        <p className="micro-text text-ink-muted">Workspace</p>
        <p className="mt-1.5 truncate text-[12px] font-medium text-ink">{doctor.clinic_name}</p>
        <p className="truncate text-[11px] text-ink-muted">{doctor.city}</p>
      </div>

      <nav aria-label="Clinic workspace" className="mt-5 flex-1 space-y-0.5 px-3">
        {DOCTOR_TABS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => onChange(item.value)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink",
                isActive
                  ? "bg-pill text-ink"
                  : "text-ink-secondary hover:bg-surface hover:text-ink",
              )}
            >
              <Icon className="size-4" strokeWidth={1.6} aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              {item.value === "queue" && queueCount > 0 ? (
                <span className="rounded-full bg-paper px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-ink-muted">
                  {queueCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-line p-3">
        <Link
          href="/patient"
          className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          <ArrowLeft className="size-4" strokeWidth={1.6} aria-hidden="true" />
          Patient view
        </Link>
        <button
          type="button"
          onClick={onSignOut}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          <LogOut className="size-4" strokeWidth={1.6} aria-hidden="true" />
          Sign out
        </button>
      </div>
    </aside>
  );
}

export interface DoctorMobileNavProps {
  active: DoctorTab;
  onChange: (tab: DoctorTab) => void;
}

export function DoctorMobileNav({ active, onChange }: DoctorMobileNavProps): React.JSX.Element {
  return (
    <nav
      aria-label="Clinic workspace"
      className="sticky top-0 z-30 grid grid-cols-5 gap-1 border-b border-line bg-canvas/90 px-2.5 py-2 backdrop-blur-md lg:hidden"
    >
      {DOCTOR_TABS.map((item) => {
        const isActive = active === item.value;
        return (
          <button
            key={item.value}
            type="button"
            onClick={() => onChange(item.value)}
            aria-current={isActive ? "page" : undefined}
            aria-label={item.label}
            className={cn(
              "rounded-full px-1 py-1.5 text-center text-[11px] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink",
              isActive ? "bg-ink text-paper" : "text-ink-secondary hover:bg-surface hover:text-ink",
            )}
          >
            {item.shortLabel}
          </button>
        );
      })}
    </nav>
  );
}
