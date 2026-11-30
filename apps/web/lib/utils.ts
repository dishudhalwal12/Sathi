import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge conditional class names with Tailwind conflict resolution. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Clamp a number into an inclusive range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Does this string contain Devanagari characters? */
export function isDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

/** First name for a warm, informal greeting. */
export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/** "RS" style initials for tiny avatars. */
export function initials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return (parts[0] ?? "S").slice(0, 2).toUpperCase();
  return `${(parts[0] ?? "").charAt(0)}${(parts[parts.length - 1] ?? "").charAt(0)}`.toUpperCase();
}

/** Indian mobile numbers: 10 digits starting 6–9, optional +91 prefix. */
export function normalizePhone(input: string): string {
  return input.replace(/[^\d]/g, "").replace(/^91(?=\d{10}$)/, "");
}

export function isValidPhone(input: string): boolean {
  return /^[6-9]\d{9}$/.test(normalizePhone(input));
}

export function formatPhone(input: string): string {
  const digits = normalizePhone(input);
  if (digits.length !== 10) return input;
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

export function isValidUserCode(input: string): boolean {
  return /^SAATHI-\d{4}$/i.test(input.trim());
}

export function normalizeUserCode(input: string): string {
  return input.trim().toUpperCase();
}

/** "just now" / "4m ago" / "3d ago" for recent activity. */
export function formatRelativeTime(input?: string | number | Date | null): string {
  if (!input) return "";
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(seconds);

  if (abs < 45) return "just now";
  if (abs < 3600) return `${Math.round(abs / 60)}m ago`;
  if (abs < 86_400) return `${Math.round(abs / 3600)}h ago`;
  if (abs < 604_800) return `${Math.round(abs / 86_400)}d ago`;
  return date.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
}

/** Clock time in IST, e.g. "10:32 AM". */
export function formatClock(input: string | number | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** Short date in IST, e.g. "Mon, 1 Dec". */
export function formatBookingDate(input?: string | null): string {
  if (!input) return "";
  const date = new Date(`${input}T00:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return input;
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** "10:30" / "10:30:00" → "10:30 AM". */
export function formatSlotTime(input?: string | null): string {
  if (!input) return "";
  const [hoursRaw, minutesRaw] = input.slice(0, 5).split(":");
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return input;
  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHour}:${minutes.toString().padStart(2, "0")} ${period}`;
}

/** "0:07" style duration from milliseconds. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/** "15 min" / "1 hr 10 min". */
export function formatWait(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "—";
  if (minutes < 5) return "under 5 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** Stable id for local, non-persisted message keys. */
export function ephemeralId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Language label for the UI. */
export function languageLabel(code?: string | null): string {
  if (!code) return "Auto";
  const lowered = code.toLowerCase();
  if (lowered.startsWith("hi")) return "Hindi";
  if (lowered.startsWith("en")) return "English";
  return code.toUpperCase();
}

/** Deliberate language detection good enough for the mock receptionist. */
export function detectLanguage(text: string): "hi" | "en" | "hi-en" {
  const devanagari = isDevanagari(text);
  const romanHindi =
    /\b(hai|hoon|haan|han|nahi|nahin|kya|mujhe|mera|meri|chahiye|karna|karo|kar|do|kijiye|dard|theek|kal|aaj|subah|shaam|bhai|ji)\b/i.test(
      text,
    );
  if (devanagari) return "hi";
  if (romanHindi) return "hi-en";
  return "en";
}

/* -------------------------------------------------------------------------- */
/*  IST dates for the clinic workspace                                        */
/* -------------------------------------------------------------------------- */

/** YYYY-MM-DD in Asia/Kolkata regardless of the browser timezone. */
export function istDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function addDaysToIso(dateIso: string, days: number): string {
  const base = new Date(`${dateIso}T12:00:00+05:30`);
  base.setUTCDate(base.getUTCDate() + days);
  return istDateString(base);
}

/** "Monday, 30 November" in IST. */
export function formatLongDate(dateIso?: string | null): string {
  const date = dateIso ? new Date(`${dateIso}T00:00:00+05:30`) : new Date();
  if (Number.isNaN(date.getTime())) return dateIso ?? "";
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** "Good morning / afternoon / evening" by IST clock. */
export function greetingForNow(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      hour12: false,
    }).format(new Date()),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
