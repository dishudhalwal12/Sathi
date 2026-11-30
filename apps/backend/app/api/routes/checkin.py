"""Walk-in QR check-in: public status + token issuance.

Both endpoints are unauthenticated by design (a poster QR is scanned by whoever
walks in). They expose nothing beyond the clinic's public profile and the
visitor's own ticket, and they never leak the queue's patient names.
"""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import DatabaseSessionDep, SettingsDep
from app.schemas.clinic import (
    CheckinRequest,
    CheckinStatus,
    CheckinTicket,
    to_confirmation,
    to_doctor,
)
from app.services import clinic

router = APIRouter(prefix="/checkin", tags=["check-in"])


@router.get(
    "/{doctor_id}/status",
    response_model=CheckinStatus,
    summary="Public clinic status for the walk-in screen (polled every 10s)",
)
async def status(doctor_id: str, session: DatabaseSessionDep) -> CheckinStatus:
    doctor = await clinic.get_doctor(session, doctor_id)
    fields = clinic.checkin_status_payload(doctor)
    return CheckinStatus(doctor=to_doctor(doctor), **fields)


@router.post(
    "/{doctor_id}",
    response_model=CheckinTicket,
    summary="Join today's queue from the QR page",
    description=(
        "Upserts the patient by (name, phone), then issues the next token (TOKEN "
        "clinics) or the earliest free slot (APPOINTMENT clinics). Retries once on "
        "a concurrent collision and returns 409 if the clinic is paused."
    ),
)
async def create_checkin(
    doctor_id: str,
    payload: CheckinRequest,
    session: DatabaseSessionDep,
    settings: SettingsDep,
) -> CheckinTicket:
    doctor = await clinic.get_doctor(session, doctor_id)
    booking, patient, wait = await clinic.create_checkin(
        session,
        doctor=doctor,
        full_name=payload.full_name,
        phone=payload.phone,
        symptoms_summary=payload.symptoms_summary,
        is_postgres=not settings.is_sqlite,
    )
    return CheckinTicket(
        user_code=patient.user_code,
        patient_id=patient.id,
        token_number=booking.token_number,
        current_serving_token=doctor.current_serving_token,
        estimated_wait_mins=wait,
        booking=to_confirmation(booking, doctor, estimated_wait_mins=wait),
    )
