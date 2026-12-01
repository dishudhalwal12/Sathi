/**
 * SAATHI — shared domain + wire types.
 *
 * This file is the contract between Person 2's UI and Person 1's FastAPI
 * service. REST payloads and WebSocket frames are both modelled here; the mock
 * adapter in `lib/mock/` implements the same shapes so the UI can be built and
 * demoed before the backend lands. Keep it in sync with the PRD, and never let
 * a component invent a response field that is not declared here.
 */

export type Language = "hi" | "en" | "hi-en";

export type BookingMode = "TOKEN" | "APPOINTMENT";
export type BookingSource = "ONLINE_VOICE" | "ONLINE_TEXT" | "OFFLINE_QR";
export type BookingStatus = "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

/* -------------------------------------------------------------------------- */
/*  Core entities                                                             */
/* -------------------------------------------------------------------------- */

export interface Patient {
  id: string;
  user_code: string;
  full_name: string;
  phone: string;
  preferred_lang: Language | string;
  last_city: string | null;
  created_at: string;
  consent_at?: string | null;
  anonymized_at?: string | null;
}

export interface Doctor {
  id: string;
  email?: string;
  full_name: string;
  clinic_name: string;
  specialization: string;
  city: string;
  pincode: string;
  address: string;
  google_maps_url: string | null;
  consultation_fee: number;
  booking_mode: BookingMode;
  working_days: string[];
  open_time: string;
  close_time: string;
  avg_consult_minutes: number;
  is_accepting_bookings: boolean;
  current_serving_token: number;
  created_at?: string;
}

export interface Booking {
  id: string;
  patient_id: string;
  doctor_id: string;
  booking_date: string;
  booking_type: BookingMode;
  source: BookingSource;
  token_number: number | null;
  slot_time: string | null;
  symptoms_summary: string | null;
  status: BookingStatus;
  attendee_name?: string | null;
  booked_at?: string;
  checked_in_at?: string | null;
  called_at?: string | null;
  created_at: string;
}

export interface BookingWithDoctor extends Booking {
  doctor: Pick<
    Doctor,
    "id" | "full_name" | "clinic_name" | "specialization" | "city" | "address" | "booking_mode"
  >;
}

/** The payload rendered in the confirmation card. */
export interface BookingConfirmation {
  booking_id?: string;
  doctor_name: string;
  clinic_name: string;
  address: string;
  booking_type: BookingMode;
  booking_date: string;
  token_number: number | null;
  slot_time: string | null;
  estimated_wait_mins: number | null;
  source?: BookingSource;
}

export interface TranscriptTurn {
  id?: string;
  role: "user" | "assistant" | "system";
  text: string;
  lang?: Language | string;
  ts: string;
}

export interface CallTranscript {
  id: string;
  patient_id: string;
  doctor_id: string | null;
  booking_id: string | null;
  messages: TranscriptTurn[];
  summary: string | null;
  emergency_triggered: boolean;
  created_at: string;
  expires_at?: string | null;
}

/* -------------------------------------------------------------------------- */
/*  Patient API                                                               */
/* -------------------------------------------------------------------------- */

export interface SignupInput {
  full_name: string;
  phone: string;
}

export interface LoginInput {
  full_name: string;
  phone: string;
  user_code: string;
}

export interface PatientHistory {
  patient: Patient;
  bookings: BookingWithDoctor[];
  transcripts: CallTranscript[];
}

export interface PatientAuthResponse {
  patient: Patient;
  recent_bookings: BookingWithDoctor[];
}

/* -------------------------------------------------------------------------- */
/*  Doctor API                                                                */
/* -------------------------------------------------------------------------- */

export interface DoctorKpis {
  total_visits: number;
  currently_serving_token: number;
  estimated_wait_mins: number;
  online_count: number;
  walkin_count: number;
  completed_count: number;
  cancelled_count: number;
}

export interface QueueEntry {
  booking: Booking;
  patient: Pick<Patient, "id" | "full_name" | "user_code" | "phone">;
  transcript_excerpt?: string | null;
  emergency_triggered?: boolean;
}

export interface DoctorDashboard {
  doctor: Doctor;
  date: string;
  kpis: DoctorKpis;
  now_serving: QueueEntry | null;
  queue: QueueEntry[];
  next_token_number: number | null;
}

export interface AppointmentSlot {
  time: string;
  status: "available" | "booked";
  patient_name?: string | null;
  /** Set when the booked patient is currently in the chair. */
  in_progress?: boolean;
}

export interface AppointmentsResponse {
  doctor: Doctor;
  date: string;
  slots: AppointmentSlot[];
}

export interface OnboardDoctorInput {
  email: string;
  full_name: string;
  clinic_name: string;
  specialization: string;
  city: string;
  pincode: string;
  address: string;
  google_maps_url?: string | null;
  consultation_fee: number;
  booking_mode: BookingMode;
  working_days: string[];
  open_time: string;
  close_time: string;
  avg_consult_minutes: number;
}

export type AvailabilityPatch = Partial<
  Pick<
    Doctor,
    | "is_accepting_bookings"
    | "open_time"
    | "close_time"
    | "booking_mode"
    | "consultation_fee"
    | "avg_consult_minutes"
    | "working_days"
  >
>;

export interface PatientSearchResponse {
  results: Array<{
    patient: Pick<Patient, "id" | "full_name" | "user_code" | "phone" | "last_city">;
    last_visit: string | null;
    visit_count: number;
    bookings: Booking[];
    transcripts: CallTranscript[];
  }>;
}

/* -------------------------------------------------------------------------- */
/*  Doctor commands (Wispr Flow dictation)                                     */
/* -------------------------------------------------------------------------- */

export type CommandIntent = "availability" | "patient_search" | "unknown";

/** One before/after line shown in the confirmation panel. */
export interface CommandChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

/**
 * What `POST /api/doctors/{id}/command` answers for one dictated sentence.
 *
 * `patch` is a preview, never a write: it is the exact body of the availability
 * PATCH the doctor confirms. It is null when the sentence would change nothing.
 */
export interface DoctorCommandResponse {
  intent: CommandIntent;
  message: string;
  patch: AvailabilityPatch | null;
  changes: CommandChange[];
  patient_query: string | null;
  used_llm: boolean;
}

/* -------------------------------------------------------------------------- */
/*  Walk-in check-in API                                                      */
/* -------------------------------------------------------------------------- */

export interface CheckinStatus {
  doctor: Doctor;
  date: string;
  current_serving_token: number;
  estimated_wait_mins: number;
  is_accepting_bookings: boolean;
  accepting_from: string | null;
}

export interface CheckinInput {
  full_name: string;
  phone: string;
  symptoms_summary?: string | null;
}

export interface CheckinTicket {
  user_code: string;
  patient_id: string;
  /** Null for appointment-mode walk-ins, where the slot is the ticket. */
  token_number: number | null;
  current_serving_token: number;
  estimated_wait_mins: number;
  booking: BookingConfirmation;
}

/* -------------------------------------------------------------------------- */
/*  Voice WebSocket protocol                                                  */
/* -------------------------------------------------------------------------- */

export type VoiceStatus = "idle" | "listening" | "transcribing" | "thinking" | "speaking";

/** Client → server. Binary frames are raw mic audio and carry no JSON. */
export type ClientVoiceFrame =
  | {
      type: "audio_start";
      format: "pcm16";
      sample_rate: number;
      channels?: number;
      turn_id?: string;
    }
  | { type: "audio_commit"; turn_id?: string }
  | { type: "audio_cancel"; turn_id?: string }
  | { type: "text_input"; text: string; turn_id?: string }
  | { type: "interrupt"; turn_id?: string }
  | { type: "end_call" };

/** Server → client. */
export type ServerVoiceFrame =
  | { type: "status"; state: VoiceStatus; turn_id?: string }
  | { type: "user_transcript"; turn_id: string; text: string; lang?: string }
  | { type: "assistant_delta"; turn_id: string; text: string }
  | { type: "assistant_message"; turn_id: string; text: string; lang?: string }
  | {
      type: "audio_chunk";
      turn_id: string;
      seq: number;
      text_ref?: string;
      mime: "audio/wav" | "audio/pcm" | "audio/mpeg";
      final: boolean;
    }
  | { type: "audio_segment_end"; turn_id: string }
  | { type: "audio_end"; turn_id: string }
  | { type: "booking_confirmed"; turn_id?: string; booking: BookingConfirmation }
  | { type: "emergency"; turn_id?: string; text: string; dial?: string }
  | { type: "error"; code?: string; message: string };

/** Session ticket handed out by the REST layer before the socket opens. */
export interface VoiceSessionTicket {
  ticket: string;
  ws_url?: string;
  expires_at: string;
}

/* -------------------------------------------------------------------------- */
/*  Health                                                                    */
/* -------------------------------------------------------------------------- */

/** Tolerant shape: Person 1 may expose flat readiness flags or the nested pair. */
export interface HealthResponse {
  status?: string;
  stt_model?: string | null;
  tts_engine?: string | null;
  llm_configured?: boolean;
  models_ready?: { stt?: boolean; tts?: boolean };
  stt_ready?: boolean;
  tts_ready?: boolean;
  workers?: number;
  [key: string]: unknown;
}

/* -------------------------------------------------------------------------- */
/*  Errors                                                                    */
/* -------------------------------------------------------------------------- */

export interface ApiErrorPayload {
  detail?: string;
  message?: string;
  code?: string;
}
