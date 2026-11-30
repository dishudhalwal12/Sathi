/**
 * Deterministic in-browser stand-in for Person 1's FastAPI + Postgres stack.
 *
 * Phase 1 of the web build runs entirely against this module so the patient
 * flow can be built and demoed before the backend lands. Seeded rows mirror
 * `database/init.sql`; patients created in the browser persist in localStorage
 * so reloading the page still lets you log back in.
 */

import { ApiError } from "@/lib/api";
import { readStoredJson, STORAGE_KEYS, writeStoredJson } from "@/lib/storage";
import type {
  Booking,
  BookingConfirmation,
  BookingWithDoctor,
  CallTranscript,
  Doctor,
  Patient,
  PatientAuthResponse,
  SignupInput,
} from "@/lib/types";
import { normalizePhone, normalizeUserCode } from "@/lib/utils";

const SEED_AT = "2026-11-20T09:00:00+05:30";

export const DEMO_PATIENT: Patient = {
  id: "22222222-2222-2222-2222-222222222201",
  user_code: "SAATHI-4821",
  full_name: "Rohit Sharma",
  phone: "9876543210",
  preferred_lang: "hi-en",
  last_city: "Jaipur",
  created_at: SEED_AT,
  consent_at: SEED_AT,
};

export const DOCTORS: Doctor[] = [
  {
    id: "11111111-1111-1111-1111-111111111101",
    email: "dr.mahesh@saathi.demo",
    full_name: "Dr. Mahesh Sharma",
    clinic_name: "Sharma Family Clinic",
    specialization: "General Physician",
    city: "Jaipur",
    pincode: "302001",
    address: "MI Road, Near Panch Batti, Jaipur",
    google_maps_url: "https://maps.google.com/?q=MI+Road+Panch+Batti+Jaipur",
    consultation_fee: 300,
    booking_mode: "TOKEN",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "09:00",
    close_time: "20:00",
    avg_consult_minutes: 10,
    is_accepting_bookings: true,
    current_serving_token: 3,
  },
  {
    id: "11111111-1111-1111-1111-111111111102",
    email: "dr.nishant@saathi.demo",
    full_name: "Dr. Nishant Kothari",
    clinic_name: "Kothari Dental Studio",
    specialization: "Dentist",
    city: "Jaipur",
    pincode: "302015",
    address: "Tonk Road, Malviya Nagar, Jaipur",
    google_maps_url: "https://maps.google.com/?q=Tonk+Road+Malviya+Nagar+Jaipur",
    consultation_fee: 500,
    booking_mode: "APPOINTMENT",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "10:00",
    close_time: "19:00",
    avg_consult_minutes: 30,
    is_accepting_bookings: true,
    current_serving_token: 0,
  },
  {
    id: "11111111-1111-1111-1111-111111111103",
    email: "dr.priya@saathi.demo",
    full_name: "Dr. Priya Verma",
    clinic_name: "Verma Heart & Care",
    specialization: "Cardiologist",
    city: "Jaipur",
    pincode: "302018",
    address: "Vaishali Nagar, Jaipur",
    google_maps_url: "https://maps.google.com/?q=Vaishali+Nagar+Jaipur",
    consultation_fee: 800,
    booking_mode: "APPOINTMENT",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    open_time: "10:00",
    close_time: "17:00",
    avg_consult_minutes: 20,
    is_accepting_bookings: true,
    current_serving_token: 0,
  },
  {
    id: "11111111-1111-1111-1111-111111111104",
    email: "dr.arjun@saathi.demo",
    full_name: "Dr. Arjun Mehta",
    clinic_name: "Mehta Skin Clinic",
    specialization: "Dermatologist",
    city: "Delhi",
    pincode: "110001",
    address: "Connaught Place, Block B, New Delhi",
    google_maps_url: "https://maps.google.com/?q=Connaught+Place+New+Delhi",
    consultation_fee: 700,
    booking_mode: "APPOINTMENT",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "10:00",
    close_time: "18:00",
    avg_consult_minutes: 20,
    is_accepting_bookings: true,
    current_serving_token: 0,
  },
  {
    id: "11111111-1111-1111-1111-111111111105",
    email: "dr.sunita@saathi.demo",
    full_name: "Dr. Sunita Rao",
    clinic_name: "Rao General Hospital",
    specialization: "General Physician",
    city: "Delhi",
    pincode: "110016",
    address: "Hauz Khas, New Delhi",
    google_maps_url: "https://maps.google.com/?q=Hauz+Khas+New+Delhi",
    consultation_fee: 400,
    booking_mode: "TOKEN",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "08:30",
    close_time: "21:00",
    avg_consult_minutes: 10,
    is_accepting_bookings: true,
    current_serving_token: 5,
  },
  {
    id: "11111111-1111-1111-1111-111111111106",
    email: "dr.kabir@saathi.demo",
    full_name: "Dr. Kabir Jain",
    clinic_name: "Jain Child Care",
    specialization: "Pediatrician",
    city: "Jaipur",
    pincode: "302004",
    address: "Raja Park, Jaipur",
    google_maps_url: "https://maps.google.com/?q=Raja+Park+Jaipur",
    consultation_fee: 450,
    booking_mode: "TOKEN",
    working_days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    open_time: "09:00",
    close_time: "19:00",
    avg_consult_minutes: 12,
    is_accepting_bookings: true,
    current_serving_token: 2,
  },
];

/* -------------------------------------------------------------------------- */
/*  Time helpers (IST regardless of the browser's timezone)                   */
/* -------------------------------------------------------------------------- */

export function istDate(offsetDays = 0): string {
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + offsetDays);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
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

function toMinutes(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":");
  return Number(hours) * 60 + Number(minutes);
}

function toClock(minutes: number): string {
  const hours = Math.floor(minutes / 60) % 24;
  return `${hours.toString().padStart(2, "0")}:${(minutes % 60).toString().padStart(2, "0")}`;
}

/* -------------------------------------------------------------------------- */
/*  Patients                                                                  */
/* -------------------------------------------------------------------------- */

function loadCreatedPatients(): Patient[] {
  return readStoredJson<Patient[]>(STORAGE_KEYS.mockPatients) ?? [];
}

function saveCreatedPatients(patients: Patient[]): void {
  writeStoredJson(STORAGE_KEYS.mockPatients, patients);
}

function allPatients(): Patient[] {
  return [DEMO_PATIENT, ...loadCreatedPatients()];
}

function generateUserCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `SAATHI-${Math.floor(1000 + Math.random() * 9000)}`;
    if (!existing.has(code)) return code;
  }
  return `SAATHI-${Date.now().toString().slice(-4)}`;
}

export function mockSignup(input: SignupInput): Patient {
  const fullName = input.full_name.trim();
  const phone = normalizePhone(input.phone);
  if (fullName.length < 2) throw new ApiError("Please enter your full name.", 422);

  const existing = allPatients().find(
    (patient) => patient.phone === phone && patient.full_name.toLowerCase() === fullName.toLowerCase(),
  );
  if (existing) return existing;

  const created = loadCreatedPatients();
  const patient: Patient = {
    id: crypto.randomUUID(),
    user_code: generateUserCode(
      new Set(allPatients().map((entry) => normalizeUserCode(entry.user_code))),
    ),
    full_name: fullName,
    phone,
    preferred_lang: "hi-en",
    last_city: "Jaipur",
    created_at: new Date().toISOString(),
    consent_at: new Date().toISOString(),
  };
  saveCreatedPatients([...created, patient]);
  return patient;
}

export function mockLogin(input: {
  full_name: string;
  phone: string;
  user_code: string;
}): PatientAuthResponse {
  const code = normalizeUserCode(input.user_code);
  const phone = normalizePhone(input.phone);
  const fullName = input.full_name.trim().toLowerCase();

  const patient = allPatients().find(
    (entry) =>
      normalizeUserCode(entry.user_code) === code &&
      entry.phone === phone &&
      entry.full_name.toLowerCase() === fullName,
  );

  if (!patient) {
    throw new ApiError(
      "We couldn't find that name, mobile number and SAATHI ID together. Check the ID from your last visit.",
      401,
      "PATIENT_NOT_FOUND",
    );
  }

  return { patient, recent_bookings: mockRecentBookings(patient) };
}

export function mockHistory(patient: Patient): { patient: Patient; bookings: BookingWithDoctor[]; transcripts: CallTranscript[] } {
  const doctor = DOCTORS[1] as Doctor;
  const booking: BookingWithDoctor = {
    id: "33333333-3333-3333-3333-333333333301",
    patient_id: patient.id,
    doctor_id: doctor.id,
    booking_date: istDate(-12),
    booking_type: "APPOINTMENT",
    source: "ONLINE_VOICE",
    token_number: null,
    slot_time: "11:30:00",
    symptoms_summary: "Dental cleaning and sensitivity",
    status: "COMPLETED",
    created_at: `${istDate(-12)}T10:40:00+05:30`,
    doctor: {
      id: doctor.id,
      full_name: doctor.full_name,
      clinic_name: doctor.clinic_name,
      specialization: doctor.specialization,
      city: doctor.city,
      address: doctor.address,
      booking_mode: doctor.booking_mode,
    },
  };

  return {
    patient,
    bookings: [booking],
    transcripts: [
      {
        id: "44444444-4444-4444-4444-444444444401",
        patient_id: patient.id,
        doctor_id: doctor.id,
        booking_id: booking.id,
        summary: "Booked a dental cleaning; mentioned sensitivity in the lower left molar.",
        emergency_triggered: false,
        created_at: `${istDate(-12)}T10:38:00+05:30`,
        expires_at: null,
        messages: [
          {
            role: "assistant",
            text: "Namaste Rohit ji, main Saathi hoon. Aaj kya taqleef hai?",
            lang: "hi-en",
            ts: `${istDate(-12)}T10:36:10+05:30`,
          },
          {
            role: "user",
            text: "Dant mein dard hai, cleaning karwani hai.",
            lang: "hi-en",
            ts: `${istDate(-12)}T10:36:22+05:30`,
          },
        ],
      },
    ],
  };
}

export function mockRecentBookings(patient: Patient): BookingWithDoctor[] {
  return mockHistory(patient).bookings;
}

/* -------------------------------------------------------------------------- */
/*  Doctor matching                                                           */
/* -------------------------------------------------------------------------- */

export function listDoctors(): Doctor[] {
  return DOCTORS;
}

export function getDoctor(id: string): Doctor {
  const doctor = DOCTORS.find((entry) => entry.id === id);
  if (!doctor) throw new ApiError("That clinic could not be found.", 404);
  return doctor;
}

export function findDoctor(options: {
  specialization?: string | null;
  city?: string | null;
  booking_mode?: "TOKEN" | "APPOINTMENT" | null;
}): Doctor | null {
  const { specialization, city, booking_mode } = options;
  const accepting = DOCTORS.filter((doctor) => doctor.is_accepting_bookings);
  const matches = accepting.filter((doctor) => {
    if (specialization && doctor.specialization.toLowerCase() !== specialization.toLowerCase()) {
      return false;
    }
    if (booking_mode && doctor.booking_mode !== booking_mode) return false;
    return true;
  });
  const local = matches.filter((doctor) => !city || doctor.city.toLowerCase() === city.toLowerCase());
  return local[0] ?? matches[0] ?? accepting.find((doctor) => !city || doctor.city === city) ?? accepting[0] ?? null;
}

/* -------------------------------------------------------------------------- */
/*  Booking creation                                                          */
/* -------------------------------------------------------------------------- */

const tokenCounters = new Map<string, number>();

function nextTokenNumber(doctor: Doctor): number {
  const cached = tokenCounters.get(doctor.id);
  if (cached !== undefined) return cached;
  // A couple of people are already waiting, so the demo shows a believable wait.
  const next = doctor.current_serving_token + 3;
  tokenCounters.set(doctor.id, next);
  return next;
}

function nextAppointmentSlot(doctor: Doctor): { date: string; slot: string } {
  const open = toMinutes(doctor.open_time);
  const close = toMinutes(doctor.close_time);
  const now = istMinutesNow();
  let candidate = Math.max(open, Math.ceil((now + 30) / 30) * 30);
  let date = istDate();
  if (candidate + 30 > close) {
    candidate = open;
    date = istDate(1);
  }
  return { date, slot: toClock(candidate) };
}

export function createMockBooking(input: {
  patient: Pick<Patient, "id" | "full_name">;
  doctor: Doctor;
  symptoms: string;
  source?: "ONLINE_VOICE" | "ONLINE_TEXT" | "OFFLINE_QR";
}): { booking: Booking; confirmation: BookingConfirmation } {
  const { patient, doctor, symptoms } = input;
  const source = input.source ?? "ONLINE_TEXT";
  const bookingDate = istDate();
  const isToken = doctor.booking_mode === "TOKEN";

  const tokenNumber = isToken ? nextTokenNumber(doctor) : null;
  const appointment = isToken ? null : nextAppointmentSlot(doctor);
  if (isToken && tokenNumber !== null) tokenCounters.set(doctor.id, tokenNumber + 1);

  const bookedAt = new Date().toISOString();
  const booking: Booking = {
    id: crypto.randomUUID(),
    patient_id: patient.id,
    doctor_id: doctor.id,
    booking_date: isToken ? bookingDate : appointment!.date,
    booking_type: doctor.booking_mode,
    source,
    token_number: tokenNumber,
    slot_time: isToken ? null : appointment!.slot,
    symptoms_summary: symptoms.slice(0, 500),
    status: "CONFIRMED",
    attendee_name: patient.full_name,
    booked_at: bookedAt,
    checked_in_at: isToken ? bookedAt : null,
    created_at: bookedAt,
  };

  const confirmation: BookingConfirmation = {
    booking_id: booking.id,
    doctor_name: doctor.full_name,
    clinic_name: doctor.clinic_name,
    address: doctor.address,
    booking_type: doctor.booking_mode,
    booking_date: booking.booking_date,
    token_number: booking.token_number,
    slot_time: booking.slot_time,
    estimated_wait_mins: isToken
      ? Math.max(0, ((booking.token_number ?? 0) - doctor.current_serving_token) * doctor.avg_consult_minutes)
      : null,
    source,
  };

  return { booking, confirmation };
}

export function mockEstimatedWait(doctor: Doctor): number {
  const ahead = Math.max(0, nextTokenNumber(doctor) - doctor.current_serving_token - 1);
  return ahead * doctor.avg_consult_minutes;
}

/* -------------------------------------------------------------------------- */
/*  Check-in fixtures (used by Phase 4)                                       */
/* -------------------------------------------------------------------------- */

export function mockCheckinStatus(doctor: Doctor): {
  doctor: Doctor;
  date: string;
  current_serving_token: number;
  estimated_wait_mins: number;
  is_accepting_bookings: boolean;
  accepting_from: string | null;
} {
  return {
    doctor,
    date: istDate(),
    current_serving_token: doctor.current_serving_token,
    estimated_wait_mins: mockEstimatedWait(doctor),
    is_accepting_bookings: doctor.is_accepting_bookings,
    accepting_from: doctor.is_accepting_bookings ? null : `${doctor.open_time} tomorrow`,
  };
}
