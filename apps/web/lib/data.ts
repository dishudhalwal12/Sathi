/**
 * Single data facade used by hooks and components.
 *
 * `?mock=0` / `NEXT_PUBLIC_USE_MOCKS=false` swaps every function to the live
 * REST client without touching a single component. Add new endpoints here as
 * their UI lands — components should never import `lib/api` or `lib/mock`
 * directly.
 */

import * as api from "@/lib/api";
import * as mock from "@/lib/mock";
import { isMockMode } from "@/lib/mode";
import type {
  AppointmentsResponse,
  AvailabilityPatch,
  CheckinInput,
  CheckinStatus,
  CheckinTicket,
  Doctor,
  DoctorCommandResponse,
  DoctorDashboard,
  LoginInput,
  OnboardDoctorInput,
  Patient,
  PatientAuthResponse,
  PatientHistory,
  PatientSearchResponse,
  SignupInput,
} from "@/lib/types";

export { isMockMode };

export function signupPatient(input: SignupInput): Promise<Patient> {
  return isMockMode() ? Promise.resolve(mock.mockSignup(input)) : api.signupPatient(input);
}

export function loginPatient(input: LoginInput): Promise<PatientAuthResponse> {
  return isMockMode() ? Promise.resolve(mock.mockLogin(input)) : api.loginPatient(input);
}

export function getPatientHistory(patientId: string): Promise<PatientHistory> {
  if (!isMockMode()) return api.getPatientHistory(patientId);
  // Phase 1 does not surface history yet; return the seeded history so the
  // contract is exercised without a backend.
  const history = mock.mockHistory(mock.DEMO_PATIENT);
  return Promise.resolve({ ...history, patient: { ...history.patient, id: patientId } });
}

/* -------------------------------------------------------------------------- */
/*  Doctor workspace                                                          */
/* -------------------------------------------------------------------------- */

/** The two one-click demo clinics shown on /doctor. */
export function listDemoDoctors(): Doctor[] {
  return isMockMode() ? mock.mockDemoDoctors() : [];
}

export function demoLoginDoctor(mode: "TOKEN" | "APPOINTMENT"): Promise<Doctor> {
  return isMockMode()
    ? Promise.resolve(mock.mockDemoLoginDoctor(mode))
    : api.demoLoginDoctor(mode);
}

export function onboardDoctor(input: OnboardDoctorInput): Promise<Doctor> {
  return isMockMode() ? Promise.resolve(mock.mockOnboardDoctor(input)) : api.onboardDoctor(input);
}

export function getDoctorDashboard(doctorId: string): Promise<DoctorDashboard> {
  return isMockMode()
    ? Promise.resolve(mock.mockDoctorDashboard(doctorId))
    : api.getDoctorDashboard(doctorId);
}

export function callNextToken(doctorId: string): Promise<DoctorDashboard> {
  return isMockMode()
    ? Promise.resolve(mock.mockCallNextToken(doctorId))
    : api.callNextToken(doctorId);
}

export function updateDoctorAvailability(
  doctorId: string,
  patch: AvailabilityPatch,
): Promise<Doctor> {
  return isMockMode()
    ? Promise.resolve(mock.mockUpdateDoctor(doctorId, patch))
    : api.updateDoctorAvailability(doctorId, patch);
}

export function getAppointments(doctorId: string, date?: string): Promise<AppointmentsResponse> {
  return isMockMode()
    ? Promise.resolve(mock.mockAppointments(doctorId, date))
    : api.getAppointments(doctorId, date);
}

export function searchDoctorPatients(
  doctorId: string,
  query: string,
): Promise<PatientSearchResponse> {
  return isMockMode()
    ? Promise.resolve(mock.mockSearchDoctorPatients(doctorId, query))
    : api.searchDoctorPatients(doctorId, query);
}

/** Dictated sentence in, typed command out (the Wispr Flow path). */
export function parseDoctorCommand(
  doctorId: string,
  text: string,
): Promise<DoctorCommandResponse> {
  return isMockMode()
    ? Promise.resolve(mock.mockParseDoctorCommand(doctorId, text))
    : api.parseDoctorCommand(doctorId, text);
}


/* -------------------------------------------------------------------------- */
/*  Walk-in QR check-in                                                       */
/* -------------------------------------------------------------------------- */

export function getCheckinStatus(doctorId: string): Promise<CheckinStatus> {
  return isMockMode()
    ? Promise.resolve(mock.mockWalkInStatus(doctorId))
    : api.getCheckinStatus(doctorId);
}

export function checkinPatient(doctorId: string, input: CheckinInput): Promise<CheckinTicket> {
  return isMockMode()
    ? Promise.resolve(mock.mockWalkInCheckin(doctorId, input))
    : api.checkin(doctorId, input);
}
