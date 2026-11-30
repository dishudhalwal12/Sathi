"""Patient endpoints: signup, the 3-field login, and visit history."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import DatabaseSessionDep
from app.schemas.clinic import (
    LoginRequest,
    PatientAuthResponse,
    PatientHistoryResponse,
    PatientOut,
    SignupRequest,
    TranscriptOut,
    to_booking_with_doctor,
    to_patient,
)
from app.services import clinic

router = APIRouter(prefix="/patients", tags=["patients"])


@router.post(
    "/signup",
    response_model=PatientOut,
    summary="Create (or return) a patient and their Saathi ID",
    description=(
        "Idempotent on (full_name, phone): calling it twice returns the same "
        "patient and the same `SAATHI-XXXX` code, so a double tap never creates "
        "duplicates."
    ),
)
async def signup(payload: SignupRequest, session: DatabaseSessionDep) -> PatientOut:
    patient = await clinic.upsert_patient(
        session,
        full_name=payload.full_name,
        phone=payload.phone,
        city=payload.last_city,
    )
    return to_patient(patient)


@router.post(
    "/login",
    response_model=PatientAuthResponse,
    summary="Returning-patient login (name + mobile + Saathi ID)",
    description=(
        "All three fields must match. The failure message is deliberately vague so "
        "the endpoint cannot be used to discover registered phone numbers."
    ),
)
async def login(payload: LoginRequest, session: DatabaseSessionDep) -> PatientAuthResponse:
    patient = await clinic.authenticate_patient(
        session,
        full_name=payload.full_name,
        phone=payload.phone,
        user_code=payload.user_code,
    )
    bookings = await clinic.patient_bookings(session, patient.id, limit=5)
    return PatientAuthResponse(
        patient=to_patient(patient),
        recent_bookings=[to_booking_with_doctor(booking, doctor) for booking, doctor in bookings],
    )


@router.get(
    "/{patient_id}/history",
    response_model=PatientHistoryResponse,
    summary="Visit history plus saved call transcripts",
)
async def history(patient_id: str, session: DatabaseSessionDep) -> PatientHistoryResponse:
    patient = await clinic.get_patient(session, patient_id)
    bookings = await clinic.patient_bookings(session, patient_id)
    transcripts = await clinic.patient_transcripts(session, patient_id)
    return PatientHistoryResponse(
        patient=to_patient(patient),
        bookings=[to_booking_with_doctor(booking, doctor) for booking, doctor in bookings],
        transcripts=[TranscriptOut.model_validate(transcript) for transcript in transcripts],
    )
