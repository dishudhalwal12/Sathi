/**
 * Typed REST client for the Saathi FastAPI service.
 *
 * Base URL precedence: runtime override (localStorage) → `NEXT_PUBLIC_API_URL`
 * → the current host on port 8000. Deriving from `window.location` keeps the app
 * working when a judge opens the deployed link from another machine, instead of
 * silently calling *their* localhost. WebSocket URLs derive the same way and use
 * `wss://` when the page is https.
 *
 * Set `NEXT_PUBLIC_API_URL=same-origin` when a reverse proxy (the LAN/tunnel
 * proxy) serves `/api` and `/ws` next to the web app. This is the production
 * path: no CORS, no mixed content, and the browser can use the microphone on an
 * HTTPS tunnel.
 */

import { readStoredString, STORAGE_KEYS } from "@/lib/storage";
import type {
  AppointmentsResponse,
  AvailabilityPatch,
  BookingConfirmation,
  CheckinInput,
  CheckinStatus,
  CheckinTicket,
  Doctor,
  DoctorCommandResponse,
  DoctorDashboard,
  HealthResponse,
  LoginInput,
  OnboardDoctorInput,
  Patient,
  PatientAuthResponse,
  PatientHistory,
  PatientSearchResponse,
  SignupInput,
  VoiceSessionTicket,
} from "@/lib/types";

export const DEFAULT_API_BASE = "http://localhost:8000";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

/* -------------------------------------------------------------------------- */
/*  URL resolution                                                            */
/* -------------------------------------------------------------------------- */

function trimBase(value: string): string {
  return value.replace(/\/+$/, "");
}

export function getApiBase(): string {
  const override = readStoredString(STORAGE_KEYS.apiBase);
  if (override?.trim()) return trimBase(override.trim());

  const fromEnv = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (fromEnv === "same-origin") return "";
  if (fromEnv) return trimBase(fromEnv);

  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }
  return DEFAULT_API_BASE;
}

export function apiUrl(path: string): string {
  return `${getApiBase()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** `http(s)` → `ws(s)`, honouring an explicit `NEXT_PUBLIC_WS_URL`. */
export function getWsBase(): string {
  const fromEnv = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (fromEnv) return trimBase(fromEnv);
  if (process.env.NEXT_PUBLIC_API_URL?.trim() === "same-origin") {
    const protocol =
      typeof window !== "undefined" && window.location.protocol === "https:" ? "wss" : "ws";
    const host =
      typeof window !== "undefined" ? window.location.host : "localhost:3000";
    return `${protocol}://${host}`;
  }
  return trimBase(getApiBase()).replace(/^http/i, "ws");
}

export function voiceSocketUrl(
  patientId: string,
  city?: string | null,
  ticket?: string | null,
): string {
  const params = new URLSearchParams({ patient_id: patientId });
  if (city?.trim()) params.set("city", city.trim());
  if (ticket?.trim()) params.set("ticket", ticket.trim());
  return `${getWsBase()}/ws/voice?${params.toString()}`;
}

/* -------------------------------------------------------------------------- */
/*  Request plumbing                                                          */
/* -------------------------------------------------------------------------- */

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  query?: Record<string, string | number | boolean | null | undefined>;
}

function withQuery(path: string, query?: RequestOptions["query"]): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== "") params.set(key, String(value));
  }
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  let detail = "";
  let code: string | undefined;
  try {
    const text = await response.text();
    try {
      const parsed = JSON.parse(text) as {
        detail?: unknown;
        message?: unknown;
        code?: unknown;
        error?: unknown;
      };
      const raw = parsed.detail ?? parsed.message ?? parsed.error ?? text;
      detail = typeof raw === "string" ? raw : JSON.stringify(raw);
      if (typeof parsed.code === "string") code = parsed.code;
    } catch {
      detail = text;
    }
  } catch {
    /* body unreadable */
  }
  detail = detail.trim().slice(0, 300);

  const fallback =
    response.status === 401
      ? "Those details don't match our records. Check your SAATHI ID and phone."
      : response.status === 409
        ? "That slot or token was just taken. Please pick another."
        : response.status === 429
          ? "Saathi is busy on another call. Try again in a few seconds."
          : response.status === 503
            ? "Saathi's voice is still warming up. You can type instead."
            : `Request failed (${response.status})`;

  return new ApiError(detail || fallback, response.status, code);
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal: externalSignal, timeoutMs = 12_000, query } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = (): void => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort);

  try {
    const response = await fetch(apiUrl(withQuery(path, query)), {
      method,
      signal: controller.signal,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) throw await errorFromResponse(response);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      if (externalSignal?.aborted) throw error;
      throw new ApiError(`Saathi did not answer in time (${Math.round(timeoutMs / 1000)}s).`, 0);
    }
    throw new ApiError(
      error instanceof Error
        ? `Cannot reach Saathi's server. ${error.message}`
        : "Cannot reach Saathi's server.",
      0,
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health", { signal, timeoutMs: 6_000 });
}

/* -------------------------------------------------------------------------- */
/*  Patients                                                                  */
/* -------------------------------------------------------------------------- */

export function signupPatient(input: SignupInput, signal?: AbortSignal): Promise<Patient> {
  return request<Patient>("/api/patients/signup", { method: "POST", body: input, signal });
}

export function loginPatient(input: LoginInput, signal?: AbortSignal): Promise<PatientAuthResponse> {
  return request<PatientAuthResponse>("/api/patients/login", {
    method: "POST",
    body: input,
    signal,
  });
}

export function getPatientHistory(
  patientId: string,
  signal?: AbortSignal,
): Promise<PatientHistory> {
  return request<PatientHistory>(`/api/patients/${encodeURIComponent(patientId)}/history`, {
    signal,
  });
}

/* -------------------------------------------------------------------------- */
/*  Doctors                                                                   */
/* -------------------------------------------------------------------------- */

export function demoLoginDoctor(
  bookingMode: "TOKEN" | "APPOINTMENT" = "TOKEN",
  signal?: AbortSignal,
): Promise<Doctor> {
  return request<Doctor>("/api/doctors/demo-login", {
    method: "POST",
    body: { booking_mode: bookingMode },
    signal,
  });
}

export function onboardDoctor(
  input: OnboardDoctorInput,
  signal?: AbortSignal,
): Promise<Doctor> {
  return request<Doctor>("/api/doctors/onboard", { method: "POST", body: input, signal });
}

export function getDoctorDashboard(
  doctorId: string,
  date?: string,
  signal?: AbortSignal,
): Promise<DoctorDashboard> {
  return request<DoctorDashboard>(
    `/api/doctors/${encodeURIComponent(doctorId)}/dashboard`,
    { signal, query: { date } },
  );
}

export function updateDoctorAvailability(
  doctorId: string,
  patch: AvailabilityPatch,
  signal?: AbortSignal,
): Promise<Doctor> {
  return request<Doctor>(`/api/doctors/${encodeURIComponent(doctorId)}/availability`, {
    method: "PATCH",
    body: patch,
    signal,
  });
}

export function callNextToken(doctorId: string, signal?: AbortSignal): Promise<DoctorDashboard> {
  return request<DoctorDashboard>(
    `/api/doctors/${encodeURIComponent(doctorId)}/queue/next`,
    { method: "POST", signal },
  );
}

export function searchDoctorPatients(
  doctorId: string,
  query: string,
  signal?: AbortSignal,
): Promise<PatientSearchResponse> {
  return request<PatientSearchResponse>(
    `/api/doctors/${encodeURIComponent(doctorId)}/patients`,
    { signal, query: { q: query, limit: 50 } },
  );
}

export function getAppointments(
  doctorId: string,
  date?: string,
  signal?: AbortSignal,
): Promise<AppointmentsResponse> {
  return request<AppointmentsResponse>(
    `/api/doctors/${encodeURIComponent(doctorId)}/appointments`,
    { signal, query: { date } },
  );
}

/**
 * Interpret one dictated sentence from the doctor dashboard.
 *
 * The timeout is long on purpose: when the built-in grammar does not cover a
 * sentence the backend may ask the configured model, and a slow answer must not
 * look like a broken clinic.
 */
export function parseDoctorCommand(
  doctorId: string,
  text: string,
  signal?: AbortSignal,
): Promise<DoctorCommandResponse> {
  return request<DoctorCommandResponse>(`/api/doctors/${encodeURIComponent(doctorId)}/command`, {
    method: "POST",
    body: { text },
    signal,
    timeoutMs: 20_000,
  });
}

/* -------------------------------------------------------------------------- */
/*  Walk-in check-in                                                          */
/* -------------------------------------------------------------------------- */

export function getCheckinStatus(
  doctorId: string,
  signal?: AbortSignal,
): Promise<CheckinStatus> {
  return request<CheckinStatus>(`/api/checkin/${encodeURIComponent(doctorId)}/status`, {
    signal,
    timeoutMs: 8_000,
  });
}

export function checkin(
  doctorId: string,
  input: CheckinInput,
  signal?: AbortSignal,
): Promise<CheckinTicket> {
  return request<CheckinTicket>(`/api/checkin/${encodeURIComponent(doctorId)}`, {
    method: "POST",
    body: input,
    signal,
  });
}

/* -------------------------------------------------------------------------- */
/*  Voice                                                                     */
/* -------------------------------------------------------------------------- */

export function requestVoiceTicket(
  patientId: string,
  city?: string | null,
  signal?: AbortSignal,
): Promise<VoiceSessionTicket> {
  return request<VoiceSessionTicket>(
    `/api/patients/${encodeURIComponent(patientId)}/voice-ticket`,
    { method: "POST", body: { city: city ?? null }, signal },
  );
}

/** Type-only re-export so callers can `import type { BookingConfirmation }`. */
export type { BookingConfirmation };
