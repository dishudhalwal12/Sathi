/**
 * Phase 3 mock clinic backend.
 *
 * Seeds a believable day for the two demo doctors (token queue + appointment
 * clinic), then supports the dashboard actions the PRD asks for: demo login,
 * onboarding, call-next, availability/settings updates, appointment slots and
 * patient/transcript search. All state lives in memory for the browser session;
 * the live FastAPI client is behind the same `lib/data.ts` facade.
 */

import { ApiError } from "@/lib/api";
import { DOCTORS, istDate, mockSignup } from "@/lib/mock/db";
import { readStoredJson, STORAGE_KEYS, writeStoredJson } from "@/lib/storage";
import type {
  AppointmentSlot,
  AppointmentsResponse,
  AvailabilityPatch,
  Booking,
  BookingSource,
  BookingStatus,
  CallTranscript,
  CheckinInput,
  CheckinStatus,
  CheckinTicket,
  Doctor,
  DoctorDashboard,
  DoctorKpis,
  OnboardDoctorInput,
  Patient,
  PatientSearchResponse,
  QueueEntry,
} from "@/lib/types";
import { normalizePhone, normalizeUserCode } from "@/lib/utils";

interface PersonSeed {
  id: string;
  full_name: string;
  user_code: string;
  phone: string;
  city: string;
}

const PEOPLE: PersonSeed[] = [
  { id: "33333333-3333-3333-3333-333333333301", full_name: "Rohit Sharma", user_code: "SAATHI-4821", phone: "9876543210", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333302", full_name: "Aarti Verma", user_code: "SAATHI-1042", phone: "9812345678", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333303", full_name: "Imran Qureshi", user_code: "SAATHI-7731", phone: "9911223344", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333304", full_name: "Sunita Devi", user_code: "SAATHI-2205", phone: "9822334455", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333305", full_name: "Kabir Singh", user_code: "SAATHI-6612", phone: "9933445566", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333306", full_name: "Meera Nair", user_code: "SAATHI-3308", phone: "9844556677", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333307", full_name: "Rakesh Yadav", user_code: "SAATHI-5544", phone: "9855667788", city: "Jaipur" },
  { id: "33333333-3333-3333-3333-333333333308", full_name: "Priyanka Joshi", user_code: "SAATHI-9182", phone: "9866778899", city: "Jaipur" },
];

const EMERGENCY_PATIENTS = new Set([PEOPLE[3]?.id ?? ""]);

interface TokenPlan {
  person: number;
  source: BookingSource;
  status: BookingStatus;
  symptoms: string;
  emergency?: boolean;
}

const TOKEN_PLAN: TokenPlan[] = [
  { person: 0, source: "ONLINE_VOICE", status: "COMPLETED", symptoms: "Bukhar aur kamzori" },
  { person: 1, source: "OFFLINE_QR", status: "COMPLETED", symptoms: "Dant ka dard" },
  { person: 2, source: "ONLINE_VOICE", status: "IN_PROGRESS", symptoms: "Pet dard aur acidity" },
  { person: 3, source: "ONLINE_VOICE", status: "CONFIRMED", symptoms: "Chest tightness — advised 108", emergency: true },
  { person: 4, source: "OFFLINE_QR", status: "CONFIRMED", symptoms: "Khansi teen din se" },
  { person: 5, source: "ONLINE_TEXT", status: "CONFIRMED", symptoms: "Skin par rash" },
  { person: 6, source: "OFFLINE_QR", status: "CONFIRMED", symptoms: "BP check aur dawa" },
  { person: 7, source: "ONLINE_VOICE", status: "CONFIRMED", symptoms: "Sirdard aur chakkar" },
];

const APPOINTMENT_PLAN: Array<{
  person: number;
  time: string;
  source: BookingSource;
  status: BookingStatus;
  symptoms: string;
}> = [
  { person: 1, time: "10:00:00", source: "ONLINE_VOICE", status: "COMPLETED", symptoms: "Dental cleaning" },
  { person: 4, time: "10:30:00", source: "OFFLINE_QR", status: "COMPLETED", symptoms: "Cavity filling review" },
  { person: 0, time: "11:00:00", source: "ONLINE_VOICE", status: "IN_PROGRESS", symptoms: "Tooth sensitivity, lower left" },
  { person: 5, time: "11:30:00", source: "ONLINE_TEXT", status: "CONFIRMED", symptoms: "Braces consultation" },
  { person: 3, time: "12:00:00", source: "ONLINE_VOICE", status: "CONFIRMED", symptoms: "Bleeding gums" },
  { person: 2, time: "15:30:00", source: "OFFLINE_QR", status: "CONFIRMED", symptoms: "Root canal follow-up" },
  { person: 6, time: "16:00:00", source: "ONLINE_VOICE", status: "CONFIRMED", symptoms: "Wisdom tooth pain" },
  { person: 7, time: "17:00:00", source: "OFFLINE_QR", status: "CANCELLED", symptoms: "Routine check-up" },
];

interface ClinicState {
  doctor: Doctor;
  queue: QueueEntry[];
}

const clinics = new Map<string, ClinicState>();
const extraDoctors = new Map<string, Doctor>();

// Rehydrate clinics created in this browser so a reload doesn't lose a queue
// the demo just advanced or settings just saved.
if (typeof window !== "undefined") {
  for (const doctor of readStoredJson<Doctor[]>(STORAGE_KEYS.mockDoctors) ?? []) {
    if (doctor?.id) extraDoctors.set(doctor.id, doctor);
  }
}

function clinicStorageKey(doctorId: string): string {
  return `${STORAGE_KEYS.mockClinicPrefix}${doctorId}`;
}

function persistClinic(state: ClinicState): void {
  writeStoredJson(clinicStorageKey(state.doctor.id), state);
}

function persistExtraDoctors(): void {
  writeStoredJson(STORAGE_KEYS.mockDoctors, [...extraDoctors.values()]);
}

function isClinicState(value: unknown): value is ClinicState {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.doctor === "object" &&
    record.doctor !== null &&
    Array.isArray(record.queue)
  );
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function toMinutes(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":");
  return Number(hours) * 60 + Number(minutes);
}

function toClock(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  return `${hours.toString().padStart(2, "0")}:${(minutes % 60).toString().padStart(2, "0")}`;
}

function istMinutesNow(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return (get("hour") % 24) * 60 + get("minute");
}

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function personToPatient(seed: PersonSeed): Patient {
  return {
    id: seed.id,
    user_code: seed.user_code,
    full_name: seed.full_name,
    phone: seed.phone,
    preferred_lang: "hi-en",
    last_city: seed.city,
    created_at: "2026-10-01T09:00:00+05:30",
    consent_at: "2026-10-01T09:00:00+05:30",
  };
}

function makeBooking(input: {
  doctor: Doctor;
  person: PersonSeed;
  date: string;
  type: "TOKEN" | "APPOINTMENT";
  source: BookingSource;
  status: BookingStatus;
  symptoms: string;
  token?: number | null;
  slot?: string | null;
  checkedInMinutesAgo?: number | null;
}): Booking {
  const createdAt =
    input.checkedInMinutesAgo !== null && input.checkedInMinutesAgo !== undefined
      ? minutesAgo(input.checkedInMinutesAgo + 5)
      : minutesAgo(30);
  return {
    id: crypto.randomUUID(),
    patient_id: input.person.id,
    doctor_id: input.doctor.id,
    booking_date: input.date,
    booking_type: input.type,
    source: input.source,
    token_number: input.token ?? null,
    slot_time: input.slot ?? null,
    symptoms_summary: input.symptoms,
    status: input.status,
    attendee_name: input.person.full_name,
    booked_at: createdAt,
    checked_in_at:
      input.checkedInMinutesAgo === null || input.checkedInMinutesAgo === undefined
        ? null
        : minutesAgo(input.checkedInMinutesAgo),
    called_at:
      input.status === "IN_PROGRESS" && input.checkedInMinutesAgo !== null && input.checkedInMinutesAgo !== undefined
        ? minutesAgo(Math.min(6, input.checkedInMinutesAgo))
        : input.status === "COMPLETED" && input.checkedInMinutesAgo !== null && input.checkedInMinutesAgo !== undefined
          ? minutesAgo(input.checkedInMinutesAgo)
          : null,
    created_at: createdAt,
  };
}

function queueEntry(
  doctor: Doctor,
  booking: Booking,
  person: PersonSeed,
  emergency = false,
): QueueEntry {
  return {
    booking,
    patient: {
      id: person.id,
      full_name: person.full_name,
      user_code: person.user_code,
      phone: person.phone,
    },
    transcript_excerpt: booking.symptoms_summary,
    emergency_triggered: emergency,
  };
}

function buildTokenQueue(doctor: Doctor): QueueEntry[] {
  const date = istDate();
  return TOKEN_PLAN.map((plan, index) => {
    const person = PEOPLE[plan.person];
    if (!person) throw new Error("Invalid mock patient");
    const booking = makeBooking({
      doctor,
      person,
      date,
      type: "TOKEN",
      source: plan.source,
      status: plan.status,
      symptoms: plan.symptoms,
      token: index + 1,
      checkedInMinutesAgo: plan.status === "IN_PROGRESS" ? 6 : 90 - index * 9,
    });
    return queueEntry(doctor, booking, person, plan.emergency ?? false);
  });
}

function buildAppointmentQueue(doctor: Doctor): QueueEntry[] {
  const date = istDate();
  return APPOINTMENT_PLAN.map((plan) => {
    const person = PEOPLE[plan.person];
    if (!person) throw new Error("Invalid mock patient");
    const booking = makeBooking({
      doctor,
      person,
      date,
      type: "APPOINTMENT",
      source: plan.source,
      status: plan.status,
      symptoms: plan.symptoms,
      slot: plan.time,
      checkedInMinutesAgo:
        plan.status === "IN_PROGRESS" ? 12 : plan.status === "COMPLETED" ? 70 : null,
    });
    return queueEntry(doctor, booking, person, plan.person === 3);
  });
}

function seedDoctorState(seed: Doctor): ClinicState {
  const doctor: Doctor = { ...seed, working_days: [...seed.working_days] };
  return {
    doctor,
    queue: doctor.booking_mode === "TOKEN" ? buildTokenQueue(doctor) : buildAppointmentQueue(doctor),
  };
}

function ensureClinic(doctorId: string): ClinicState {
  const cached = clinics.get(doctorId);
  if (cached) return cached;

  const stored = readStoredJson<unknown>(clinicStorageKey(doctorId));
  if (isClinicState(stored)) {
    clinics.set(doctorId, stored);
    return stored;
  }

  const seed = DOCTORS.find((doctor) => doctor.id === doctorId) ?? extraDoctors.get(doctorId);
  if (!seed) throw new ApiError("That clinic could not be found.", 404);
  const state = seedDoctorState(seed);
  clinics.set(doctorId, state);
  persistClinic(state);
  return state;
}

function stateForNewDoctor(doctor: Doctor): ClinicState {
  const state: ClinicState = { doctor, queue: [] };
  clinics.set(doctor.id, state);
  extraDoctors.set(doctor.id, doctor);
  persistClinic(state);
  persistExtraDoctors();
  return state;
}

function sortedQueue(queue: QueueEntry[]): QueueEntry[] {
  return [...queue].sort((left, right) => {
    const leftKey = left.booking.token_number ?? toMinutes(left.booking.slot_time ?? "23:59");
    const rightKey = right.booking.token_number ?? toMinutes(right.booking.slot_time ?? "23:59");
    return leftKey - rightKey;
  });
}

function cloneQueue(queue: QueueEntry[]): QueueEntry[] {
  return queue.map((entry) => ({
    ...entry,
    booking: { ...entry.booking },
    patient: { ...entry.patient },
  }));
}

function buildDashboard(state: ClinicState): DoctorDashboard {
  const current = state.queue.find((entry) => entry.booking.status === "IN_PROGRESS") ?? null;
  const active = state.queue.filter((entry) => entry.booking.status !== "CANCELLED");
  const confirmed = state.queue.filter((entry) => entry.booking.status === "CONFIRMED");
  const tokenMode = state.doctor.booking_mode === "TOKEN";
  const tokenNumbers = state.queue
    .map((entry) => entry.booking.token_number)
    .filter((token): token is number => typeof token === "number");

  state.doctor.current_serving_token = tokenMode
    ? (current?.booking.token_number ?? 0)
    : 0;

  const kpis: DoctorKpis = {
    total_visits: active.length,
    currently_serving_token: state.doctor.current_serving_token,
    estimated_wait_mins: tokenMode ? confirmed.length * state.doctor.avg_consult_minutes : 0,
    online_count: state.queue.filter((entry) => entry.booking.source !== "OFFLINE_QR").length,
    walkin_count: state.queue.filter((entry) => entry.booking.source === "OFFLINE_QR").length,
    completed_count: state.queue.filter((entry) => entry.booking.status === "COMPLETED").length,
    cancelled_count: state.queue.filter((entry) => entry.booking.status === "CANCELLED").length,
  };

  return {
    doctor: { ...state.doctor, working_days: [...state.doctor.working_days] },
    date: istDate(),
    kpis,
    now_serving: current
      ? {
          ...current,
          booking: { ...current.booking },
          patient: { ...current.patient },
        }
      : null,
    queue: cloneQueue(sortedQueue(state.queue)),
    next_token_number: tokenMode ? (tokenNumbers.length ? Math.max(...tokenNumbers) + 1 : 1) : null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Public mock actions                                                       */
/* -------------------------------------------------------------------------- */

export function mockDemoDoctors(): Doctor[] {
  return DOCTORS.filter((doctor) =>
    ["dr.mahesh@saathi.demo", "dr.nishant@saathi.demo"].includes(doctor.email ?? ""),
  ).map((doctor) => ({ ...doctor }));
}

export function mockDemoLoginDoctor(mode: "TOKEN" | "APPOINTMENT"): Doctor {
  const seed = DOCTORS.find((doctor) => doctor.booking_mode === mode);
  if (!seed) throw new ApiError("No demo clinic is configured for that mode.", 404);
  return { ...ensureClinic(seed.id).doctor };
}

export function mockOnboardDoctor(input: OnboardDoctorInput): Doctor {
  const email = input.email.trim().toLowerCase();
  const existing = [...DOCTORS, ...extraDoctors.values()].find(
    (doctor) => doctor.email?.toLowerCase() === email,
  );
  if (existing) return { ...ensureClinic(existing.id).doctor };

  const doctor: Doctor = {
    id: crypto.randomUUID(),
    email,
    full_name: input.full_name.trim(),
    clinic_name: input.clinic_name.trim(),
    specialization: input.specialization,
    city: input.city.trim(),
    pincode: input.pincode.trim(),
    address: input.address.trim(),
    google_maps_url: input.google_maps_url?.trim() || null,
    consultation_fee: input.consultation_fee,
    booking_mode: input.booking_mode,
    working_days: [...input.working_days],
    open_time: input.open_time,
    close_time: input.close_time,
    avg_consult_minutes: input.avg_consult_minutes,
    is_accepting_bookings: true,
    current_serving_token: 0,
    created_at: new Date().toISOString(),
  };
  stateForNewDoctor(doctor);
  return { ...doctor };
}

export function mockDoctorDashboard(doctorId: string): DoctorDashboard {
  return buildDashboard(ensureClinic(doctorId));
}

export function mockCallNextToken(doctorId: string): DoctorDashboard {
  const state = ensureClinic(doctorId);

  const current = state.queue.find((entry) => entry.booking.status === "IN_PROGRESS");
  if (current) current.booking.status = "COMPLETED";

  const next = sortedQueue(state.queue.filter((entry) => entry.booking.status === "CONFIRMED"))[0];
  if (next) {
    next.booking.status = "IN_PROGRESS";
    next.booking.checked_in_at = next.booking.checked_in_at ?? new Date().toISOString();
    next.booking.called_at = new Date().toISOString();
    if (state.doctor.booking_mode === "TOKEN" && next.booking.token_number !== null) {
      state.doctor.current_serving_token = next.booking.token_number;
    }
  }

  const dashboard = buildDashboard(state);
  persistClinic(state);
  return dashboard;
}

export function mockUpdateDoctor(
  doctorId: string,
  patch: AvailabilityPatch,
): Doctor {
  const state = ensureClinic(doctorId);
  Object.assign(state.doctor, patch);
  persistClinic(state);
  return { ...state.doctor, working_days: [...state.doctor.working_days] };
}

export function mockAppointments(doctorId: string, date?: string): AppointmentsResponse {
  const state = ensureClinic(doctorId);
  const targetDate = date || istDate();
  const doctor = state.doctor;
  const open = toMinutes(doctor.open_time);
  const close = toMinutes(doctor.close_time);
  const slots: AppointmentSlot[] = [];

  for (let minute = open; minute + 30 <= close; minute += 30) {
    const time = `${toClock(minute)}:00`;
    const entry = state.queue.find(
      (candidate) =>
        candidate.booking.booking_date === targetDate && candidate.booking.slot_time === time,
    );

    if (entry) {
      slots.push({
        time,
        status: entry.booking.status === "CANCELLED" ? "available" : "booked",
        patient_name: entry.patient.full_name,
        in_progress: entry.booking.status === "IN_PROGRESS",
      });
      continue;
    }

    // Deterministic booked slots on future dates so paging looks alive.
    const hash = [...`${targetDate}${time}`].reduce((total, char) => total + char.charCodeAt(0), 0);
    const booked = targetDate !== istDate() && hash % 5 === 0;
    slots.push({
      time,
      status: booked ? "booked" : "available",
      patient_name: booked ? (PEOPLE[hash % PEOPLE.length]?.full_name ?? "Reserved") : null,
    });
  }

  return {
    doctor: { ...doctor, working_days: [...doctor.working_days] },
    date: targetDate,
    slots,
  };
}

function transcriptFor(
  person: PersonSeed,
  doctorId: string,
  bookingId: string,
  emergency: boolean,
  index: number,
): CallTranscript {
  const created = minutesAgo(120 + index * 7);
  const messages: CallTranscript["messages"] = [
    {
      role: "assistant",
      text: `Namaste ${person.full_name.split(" ")[0]} ji, main Saathi hoon. Aaj kya taqleef hai?`,
      lang: "hi-en",
      ts: created,
    },
    {
      role: "user",
      text: index % 2 === 0 ? "Doctor se milna hai, appointment chahiye." : "Aaj ka token chahiye.",
      lang: "hi-en",
      ts: minutesAgo(118 + index * 7),
    },
  ];

  if (emergency) {
    messages.push(
      {
        role: "user",
        text: "Seene mein dard hai aur saans nahi aa rahi.",
        lang: "hi-en",
        ts: minutesAgo(116 + index * 7),
      },
      {
        role: "assistant",
        text: "Please abhi 108 par call kijiye ya nearest emergency department jaiye. Main appointment book nahi kar sakti is waqt.",
        lang: "hi-en",
        ts: minutesAgo(115 + index * 7),
      },
    );
  } else {
    messages.push({
      role: "assistant",
      text: "Theek hai, main aapke liye slot dekh rahi hoon. Clinic ka address confirmation card mein hai.",
      lang: "hi-en",
      ts: minutesAgo(114 + index * 7),
    });
  }

  return {
    id: `transcript-${person.id}-${doctorId.slice(-3)}`,
    patient_id: person.id,
    doctor_id: doctorId,
    booking_id: bookingId,
    messages,
    summary: emergency
      ? "Emergency symptoms detected; caller advised to dial 108."
      : "Booked a consultation; symptoms captured from the voice call.",
    emergency_triggered: emergency,
    created_at: created,
    expires_at: null,
  };
}

export function mockSearchDoctorPatients(
  doctorId: string,
  query: string,
): PatientSearchResponse {
  const state = ensureClinic(doctorId);
  if (state.queue.length === 0) return { results: [] };
  const normalized = query.trim().toLowerCase();
  const digits = normalizePhone(normalized);
  const results = PEOPLE.filter((person) => {
    if (!normalized) return true;
    return (
      person.full_name.toLowerCase().includes(normalized) ||
      (digits.length > 0 && person.phone.includes(digits)) ||
      normalizeUserCode(person.user_code).toLowerCase().includes(normalized)
    );
  }).map((person, index) => {
    const patient = personToPatient(person);
    const todays = state.queue.filter((entry) => entry.booking.patient_id === person.id);
    const past = makeBooking({
      doctor: state.doctor,
      person,
      date: istDate(-14 - index),
      type: state.doctor.booking_mode,
      source: index % 2 === 0 ? "ONLINE_VOICE" : "OFFLINE_QR",
      status: "COMPLETED",
      symptoms: "Follow-up consultation",
      token: state.doctor.booking_mode === "TOKEN" ? 1 : null,
      slot: state.doctor.booking_mode === "TOKEN" ? null : "10:30:00",
      checkedInMinutesAgo: 60,
    });
    const bookings = [...todays.map((entry) => ({ ...entry.booking })), past];
    const emergency = EMERGENCY_PATIENTS.has(person.id);
    const transcript = transcriptFor(
      person,
      doctorId,
      todays[0]?.booking.id ?? past.id,
      emergency,
      index,
    );
    return {
      patient,
      last_visit: istDate(),
      visit_count: bookings.length,
      bookings,
      transcripts: [transcript],
    };
  });

  return { results: results.slice(0, 50) };
}


/* -------------------------------------------------------------------------- */
/*  Walk-in QR check-in                                                       */
/* -------------------------------------------------------------------------- */

export function mockWalkInStatus(doctorId: string): CheckinStatus {
  const state = ensureClinic(doctorId);
  const current = state.queue.find((entry) => entry.booking.status === "IN_PROGRESS") ?? null;
  const waiting = state.queue.filter((entry) => entry.booking.status === "CONFIRMED").length;
  const tokenMode = state.doctor.booking_mode === "TOKEN";

  return {
    doctor: { ...state.doctor, working_days: [...state.doctor.working_days] },
    date: istDate(),
    current_serving_token: current?.booking.token_number ?? 0,
    estimated_wait_mins: tokenMode ? waiting * state.doctor.avg_consult_minutes : 0,
    is_accepting_bookings: state.doctor.is_accepting_bookings,
    accepting_from: state.doctor.is_accepting_bookings
      ? null
      : `${state.doctor.open_time} tomorrow`,
  };
}

export function mockWalkInCheckin(doctorId: string, input: CheckinInput): CheckinTicket {
  const state = ensureClinic(doctorId);
  if (!state.doctor.is_accepting_bookings) {
    throw new ApiError("This clinic has paused walk-in bookings. Please ask the reception.", 409);
  }

  const name = input.full_name.trim();
  if (name.length < 2) throw new ApiError("Enter the patient's full name.", 422);
  const patient = mockSignup({ full_name: name, phone: input.phone });
  const symptoms = input.symptoms_summary?.trim() || "Walk-in check-in";
  const current = state.queue.find((entry) => entry.booking.status === "IN_PROGRESS") ?? null;
  const tokenMode = state.doctor.booking_mode === "TOKEN";
  const now = new Date().toISOString();

  let bookingDate = istDate();
  let tokenNumber: number | null = null;
  let slotTime: string | null = null;

  if (tokenMode) {
    const tokens = state.queue
      .map((entry) => entry.booking.token_number)
      .filter((token): token is number => typeof token === "number");
    tokenNumber = tokens.length ? Math.max(...tokens) + 1 : 1;
  } else {
    slotTime = nextOpenSlot(state);
    if (!slotTime) {
      bookingDate = istDate(1);
      slotTime = `${state.doctor.open_time}:00`;
    }
  }

  const booking: Booking = {
    id: crypto.randomUUID(),
    patient_id: patient.id,
    doctor_id: state.doctor.id,
    booking_date: bookingDate,
    booking_type: state.doctor.booking_mode,
    source: "OFFLINE_QR",
    token_number: tokenNumber,
    slot_time: slotTime,
    symptoms_summary: symptoms,
    status: "CONFIRMED",
    attendee_name: patient.full_name,
    booked_at: now,
    checked_in_at: now,
    called_at: null,
    created_at: now,
  };

  state.queue.push({
    booking,
    patient: {
      id: patient.id,
      full_name: patient.full_name,
      user_code: patient.user_code,
      phone: patient.phone,
    },
    transcript_excerpt: symptoms,
    emergency_triggered: false,
  });
  persistClinic(state);

  const estimatedWait = tokenMode
    ? Math.max(0, (tokenNumber ?? 1) - (current?.booking.token_number ?? 0)) *
      state.doctor.avg_consult_minutes
    : 0;

  return {
    user_code: patient.user_code,
    patient_id: patient.id,
    token_number: tokenNumber,
    current_serving_token: current?.booking.token_number ?? 0,
    estimated_wait_mins: estimatedWait,
    booking: {
      booking_id: booking.id,
      doctor_name: state.doctor.full_name,
      clinic_name: state.doctor.clinic_name,
      address: state.doctor.address,
      booking_type: state.doctor.booking_mode,
      booking_date: bookingDate,
      token_number: tokenNumber,
      slot_time: slotTime,
      estimated_wait_mins: estimatedWait,
      source: "OFFLINE_QR",
    },
  };
}

function nextOpenSlot(state: ClinicState): string | null {
  const open = toMinutes(state.doctor.open_time);
  const close = toMinutes(state.doctor.close_time);
  const now = istMinutesNow();
  let candidate = Math.max(open, Math.ceil((now + 15) / 30) * 30);
  const today = istDate();
  const booked = new Set(
    state.queue
      .filter((entry) => entry.booking.booking_date === today && entry.booking.status !== "CANCELLED")
      .map((entry) => entry.booking.slot_time),
  );

  while (candidate + 30 <= close) {
    const time = `${toClock(candidate)}:00`;
    if (!booked.has(time)) return time;
    candidate += 30;
  }
  return null;
}
