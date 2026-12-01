"""Doctor workspace: demo login, onboarding, dashboard, queue, slots, search."""

from __future__ import annotations

from datetime import date as date_type

from fastapi import APIRouter, Query

from app.api.deps import DatabaseSessionDep, SettingsDep
from app.core.exceptions import ForbiddenError
from app.core.time import today_ist
from app.schemas.clinic import (
    AppointmentSlot,
    AppointmentsResponse,
    AvailabilityPatch,
    CommandRequest,
    DemoLoginRequest,
    DoctorCommandResponse,
    DoctorDashboard,
    DoctorKpis,
    DoctorOut,
    OnboardRequest,
    PatientSearchHit,
    PatientSearchResponse,
    QueueEntry,
    TranscriptOut,
    to_booking,
    to_doctor,
)
from app.services import clinic, doctor_commands

router = APIRouter(prefix="/doctors", tags=["doctors"])


def _entry(payload: dict) -> QueueEntry:
    return QueueEntry(
        booking=to_booking(payload["booking"]),
        patient=payload["patient"],
        transcript_excerpt=payload["transcript_excerpt"],
        emergency_triggered=payload["emergency_triggered"],
    )


def _dashboard(payload: dict) -> DoctorDashboard:
    return DoctorDashboard(
        doctor=to_doctor(payload["doctor"]),
        date=payload["date"],
        kpis=DoctorKpis(**payload["kpis"]),
        now_serving=_entry(payload["now_serving"]) if payload["now_serving"] else None,
        queue=[_entry(item) for item in payload["queue"]],
        next_token_number=payload["next_token_number"],
    )


async def _dashboard_for(session, doctor, day: date_type) -> DoctorDashboard:
    rows = await clinic.day_bookings(session, doctor_id=doctor.id, day=day)
    transcripts = await clinic.transcripts_for_bookings(session, [booking.id for booking, _ in rows])
    return _dashboard(clinic.dashboard_payload(doctor, rows, transcripts, day=day))


def _parse_day(value: str | None) -> date_type:
    if not value:
        return today_ist()
    try:
        return date_type.fromisoformat(value)
    except ValueError:
        return today_ist()


@router.post(
    "/demo-login",
    response_model=DoctorOut,
    summary="One-click judge login into a seeded clinic",
)
async def demo_login(
    payload: DemoLoginRequest,
    session: DatabaseSessionDep,
    settings: SettingsDep,
) -> DoctorOut:
    if not settings.enable_demo_login:
        raise ForbiddenError("Demo login is disabled on this deployment.")
    doctor = await clinic.demo_doctor(session, payload.resolve_mode())
    return to_doctor(doctor)


@router.post(
    "/onboard",
    response_model=DoctorOut,
    summary="Register a clinic (idempotent on email)",
)
async def onboard(payload: OnboardRequest, session: DatabaseSessionDep) -> DoctorOut:
    doctor = await clinic.onboard_doctor(session, payload)
    return to_doctor(doctor)


@router.get(
    "/{doctor_id}/dashboard",
    response_model=DoctorDashboard,
    summary="Today's queue, KPIs and the patient in the chair",
)
async def dashboard(
    doctor_id: str,
    session: DatabaseSessionDep,
    date: str | None = Query(default=None, description="YYYY-MM-DD, defaults to today (IST)"),
) -> DoctorDashboard:
    doctor = await clinic.get_doctor(session, doctor_id)
    return await _dashboard_for(session, doctor, _parse_day(date))


@router.patch(
    "/{doctor_id}/availability",
    response_model=DoctorOut,
    summary="Toggle bookings, hours, fee and clinic mode",
)
async def availability(
    doctor_id: str,
    payload: AvailabilityPatch,
    session: DatabaseSessionDep,
) -> DoctorOut:
    doctor = await clinic.get_doctor(session, doctor_id)
    doctor = await clinic.update_availability(session, doctor, payload)
    return to_doctor(doctor)


@router.post(
    "/{doctor_id}/command",
    response_model=DoctorCommandResponse,
    summary="Interpret a dictated clinic command (Wispr Flow or typed)",
    description=(
        "Turns one sentence from the doctor into a typed change: a schedule patch "
        "to preview and confirm, or a patient name to search. Nothing is written "
        "here — a confirmed availability patch goes through PATCH /availability."
    ),
)
async def command(
    doctor_id: str,
    payload: CommandRequest,
    session: DatabaseSessionDep,
    settings: SettingsDep,
) -> DoctorCommandResponse:
    doctor = await clinic.get_doctor(session, doctor_id)
    result = await doctor_commands.interpret(payload.text, doctor, settings)
    return DoctorCommandResponse(**result.as_payload())


@router.post(
    "/{doctor_id}/queue/next",
    response_model=DoctorDashboard,
    summary="Complete the current patient and call the next one",
    description=(
        "Returns the refreshed dashboard so the UI never has to guess. Serialised "
        "per clinic: two fast clicks can only advance the queue once each."
    ),
)
async def queue_next(doctor_id: str, session: DatabaseSessionDep) -> DoctorDashboard:
    doctor = await clinic.get_doctor(session, doctor_id)
    day = today_ist()
    doctor = await clinic.call_next_token(session, doctor, day=day)
    return await _dashboard_for(session, doctor, day)


@router.get(
    "/{doctor_id}/appointments",
    response_model=AppointmentsResponse,
    summary="Slot grid for one day (30-min slots from open to close)",
)
async def appointments(
    doctor_id: str,
    session: DatabaseSessionDep,
    date: str | None = Query(default=None, description="YYYY-MM-DD, defaults to today (IST)"),
) -> AppointmentsResponse:
    doctor = await clinic.get_doctor(session, doctor_id)
    payload = await clinic.appointments_payload(session, doctor, _parse_day(date))
    return AppointmentsResponse(
        doctor=to_doctor(payload["doctor"]),
        date=payload["date"],
        slots=[AppointmentSlot(**slot) for slot in payload["slots"]],
    )


@router.get(
    "/{doctor_id}/patients",
    response_model=PatientSearchResponse,
    summary="Search patients by name, mobile or Saathi ID",
)
async def search(
    doctor_id: str,
    session: DatabaseSessionDep,
    q: str = Query(default="", max_length=80),
) -> PatientSearchResponse:
    await clinic.get_doctor(session, doctor_id)
    hits = await clinic.search_patients(session, query=q)
    return PatientSearchResponse(
        results=[
            PatientSearchHit(
                patient={
                    "id": hit["patient"].id,
                    "full_name": hit["patient"].full_name,
                    "user_code": hit["patient"].user_code,
                    "phone": hit["patient"].phone,
                    "last_city": hit["patient"].last_city,
                },
                last_visit=hit["last_visit"],
                visit_count=hit["visit_count"],
                bookings=[to_booking(booking) for booking in hit["bookings"]],
                transcripts=[
                    TranscriptOut.model_validate(transcript) for transcript in hit["transcripts"]
                ],
            )
            for hit in hits
        ]
    )
