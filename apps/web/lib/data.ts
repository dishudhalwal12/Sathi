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
  LoginInput,
  Patient,
  PatientAuthResponse,
  PatientHistory,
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

/** Doctors available for the mock/demo clinic picker (Phase 3). */
export function listDemoDoctors() {
  return mock.listDoctors();
}
