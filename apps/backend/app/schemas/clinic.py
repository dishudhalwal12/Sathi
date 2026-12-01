"""Wire schemas for the clinic API.

These mirror ``apps/web/lib/types.ts`` field for field — that file is the contract
the UI was built against, so a rename here is a breaking frontend change.

Times and dates are serialised as strings on purpose: the UI renders ``HH:MM`` and
``YYYY-MM-DD`` directly and tolerates nothing else in the common path.
"""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.contacts import is_valid_phone, normalise_phone
from app.core.time import to_hhmm

BookingMode = Literal["TOKEN", "APPOINTMENT"]
BookingSource = Literal["ONLINE_VOICE", "ONLINE_TEXT", "OFFLINE_QR"]
BookingStatus = Literal["CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]
Language = Literal["hi", "en", "hi-en"]


class _ORM(BaseModel):
    """Base for models built from ORM rows."""

    model_config = ConfigDict(from_attributes=True)


class PhoneMixin(BaseModel):
    """Normalises the phone to 10 digits before validation happens."""

    phone: str

    @field_validator("phone", mode="before")
    @classmethod
    def _clean_phone(cls, value: object) -> object:
        if isinstance(value, str):
            return normalise_phone(value) or value.strip()
        return value

    @field_validator("phone")
    @classmethod
    def _check_phone(cls, value: str) -> str:
        if not is_valid_phone(value):
            raise ValueError("Enter a 10-digit Indian mobile number")
        return value


# ---------------------------------------------------------------------------
# Entities
# ---------------------------------------------------------------------------


class PatientOut(_ORM):
    id: str
    user_code: str
    full_name: str
    phone: str
    preferred_lang: str = "hi-en"
    last_city: str | None = None
    created_at: datetime
    consent_at: datetime | None = None
    anonymized_at: datetime | None = None


class DoctorOut(_ORM):
    id: str
    email: str | None = None
    full_name: str
    clinic_name: str
    specialization: str
    city: str
    pincode: str
    address: str
    google_maps_url: str | None = None
    consultation_fee: int
    booking_mode: BookingMode
    working_days: list[str]
    open_time: str
    close_time: str
    avg_consult_minutes: int
    is_accepting_bookings: bool
    current_serving_token: int
    created_at: datetime | None = None


class DoctorSummary(_ORM):
    id: str
    full_name: str
    clinic_name: str
    specialization: str
    city: str
    address: str
    booking_mode: BookingMode


class BookingOut(_ORM):
    id: str
    patient_id: str
    doctor_id: str
    booking_date: str
    booking_type: BookingMode
    source: BookingSource
    token_number: int | None = None
    slot_time: str | None = None
    symptoms_summary: str | None = None
    status: BookingStatus
    attendee_name: str | None = None
    booked_at: datetime | None = None
    checked_in_at: datetime | None = None
    called_at: datetime | None = None
    created_at: datetime


class BookingWithDoctor(BookingOut):
    doctor: DoctorSummary


class TranscriptOut(_ORM):
    id: str
    patient_id: str
    doctor_id: str | None = None
    booking_id: str | None = None
    messages: list[dict[str, Any]] = Field(default_factory=list)
    summary: str | None = None
    emergency_triggered: bool = False
    expires_at: datetime | None = None
    created_at: datetime


class BookingConfirmation(BaseModel):
    """What the patient sees on the confirmation card / walk-in ticket."""

    booking_id: str | None = None
    doctor_name: str
    clinic_name: str
    address: str
    booking_type: BookingMode
    booking_date: str
    token_number: int | None = None
    slot_time: str | None = None
    estimated_wait_mins: int | None = None
    source: BookingSource | None = None


# ---------------------------------------------------------------------------
# Patient endpoints
# ---------------------------------------------------------------------------


class SignupRequest(PhoneMixin):
    full_name: str = Field(min_length=2, max_length=120)
    last_city: str | None = Field(default=None, max_length=80)


class LoginRequest(PhoneMixin):
    full_name: str = Field(min_length=2, max_length=120)
    user_code: str = Field(min_length=4, max_length=20)


class PatientAuthResponse(BaseModel):
    patient: PatientOut
    recent_bookings: list[BookingWithDoctor] = Field(default_factory=list)


class PatientHistoryResponse(BaseModel):
    patient: PatientOut
    bookings: list[BookingWithDoctor] = Field(default_factory=list)
    transcripts: list[TranscriptOut] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Check-in endpoints
# ---------------------------------------------------------------------------


class CheckinStatus(BaseModel):
    doctor: DoctorOut
    date: str
    current_serving_token: int
    estimated_wait_mins: int
    is_accepting_bookings: bool
    accepting_from: str | None = None


class CheckinRequest(PhoneMixin):
    full_name: str = Field(min_length=2, max_length=120)
    symptoms_summary: str | None = Field(default=None, max_length=500)


class CheckinTicket(BaseModel):
    user_code: str
    patient_id: str
    token_number: int | None = None
    current_serving_token: int
    estimated_wait_mins: int
    booking: BookingConfirmation


# ---------------------------------------------------------------------------
# Doctor endpoints
# ---------------------------------------------------------------------------


class DemoLoginRequest(BaseModel):
    """The UI sends ``booking_mode``; ``mode`` is accepted as a legacy alias."""

    booking_mode: BookingMode | None = None
    mode: BookingMode | None = None

    def resolve_mode(self) -> BookingMode:
        return self.booking_mode or self.mode or "TOKEN"


class OnboardRequest(BaseModel):
    email: str = Field(min_length=5, max_length=150)
    full_name: str = Field(min_length=2, max_length=120)
    clinic_name: str = Field(min_length=2, max_length=160)
    specialization: str = Field(min_length=2, max_length=100)
    city: str = Field(min_length=2, max_length=80)
    pincode: str = Field(min_length=4, max_length=12)
    address: str = Field(min_length=5)
    google_maps_url: str | None = None
    consultation_fee: int = Field(default=500, ge=0, le=100_000)
    booking_mode: BookingMode = "TOKEN"
    working_days: list[str] = Field(
        default_factory=lambda: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    )
    open_time: str = "09:00"
    close_time: str = "18:00"
    avg_consult_minutes: int = Field(default=15, ge=5, le=120)

    @field_validator("email")
    @classmethod
    def _check_email(cls, value: str) -> str:
        value = value.strip().lower()
        if "@" not in value or "." not in value.split("@")[-1]:
            raise ValueError("Enter a valid email address")
        return value

    @field_validator("open_time", "close_time")
    @classmethod
    def _check_time(cls, value: str) -> str:
        from app.core.time import parse_hhmm, to_hhmm

        return to_hhmm(parse_hhmm(value)) or value


class AvailabilityPatch(BaseModel):
    is_accepting_bookings: bool | None = None
    open_time: str | None = None
    close_time: str | None = None
    booking_mode: BookingMode | None = None
    consultation_fee: int | None = Field(default=None, ge=0, le=100_000)
    avg_consult_minutes: int | None = Field(default=None, ge=5, le=120)
    working_days: list[str] | None = None

    @field_validator("open_time", "close_time")
    @classmethod
    def _check_time(cls, value: str | None) -> str | None:
        if value is None:
            return None
        from app.core.time import parse_hhmm, to_hhmm

        return to_hhmm(parse_hhmm(value))


class CommandRequest(BaseModel):
    """One dictated sentence from the doctor dashboard (Wispr Flow types it in)."""

    text: str = Field(min_length=1, max_length=500)

    @field_validator("text")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Type or dictate a command first")
        return value


class CommandChange(BaseModel):
    """A single before/after line the doctor confirms."""

    field: str
    label: str
    before: str
    after: str


class DoctorCommandResponse(BaseModel):
    """The parsed command. An availability change is a preview, never a write.

    ``patch`` is exactly the body of ``PATCH /doctors/{id}/availability``, so the
    dashboard applies a confirmed command through the endpoint that already exists.
    """

    intent: Literal["availability", "patient_search", "unknown"]
    message: str
    #: Ready to POST straight to ``PATCH /doctors/{id}/availability``; only the
    #: fields that change appear, so an empty diff is an empty object.
    patch: dict[str, Any] | None = None
    changes: list[CommandChange] = Field(default_factory=list)
    patient_query: str | None = None
    used_llm: bool = False


class DoctorKpis(BaseModel):
    total_visits: int = 0
    currently_serving_token: int = 0
    estimated_wait_mins: int = 0
    online_count: int = 0
    walkin_count: int = 0
    completed_count: int = 0
    cancelled_count: int = 0


class QueueEntry(BaseModel):
    booking: BookingOut
    patient: dict[str, Any]
    transcript_excerpt: str | None = None
    emergency_triggered: bool = False


class DoctorDashboard(BaseModel):
    doctor: DoctorOut
    date: str
    kpis: DoctorKpis
    now_serving: QueueEntry | None = None
    queue: list[QueueEntry] = Field(default_factory=list)
    next_token_number: int | None = None


class AppointmentSlot(BaseModel):
    time: str
    status: Literal["available", "booked"]
    patient_name: str | None = None
    in_progress: bool = False


class AppointmentsResponse(BaseModel):
    doctor: DoctorOut
    date: str
    slots: list[AppointmentSlot] = Field(default_factory=list)


class PatientSearchHit(BaseModel):
    patient: dict[str, Any]
    last_visit: str | None = None
    visit_count: int = 0
    bookings: list[BookingOut] = Field(default_factory=list)
    transcripts: list[TranscriptOut] = Field(default_factory=list)


class PatientSearchResponse(BaseModel):
    results: list[PatientSearchHit] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# ORM -> wire mappers (explicit, so a missing column fails loudly in tests)
# ---------------------------------------------------------------------------


def _iso(value: date | None) -> str | None:
    return value.isoformat() if value is not None else None


def to_patient(row: Any) -> PatientOut:
    return PatientOut(
        id=row.id,
        user_code=row.user_code,
        full_name=row.full_name,
        phone=row.phone,
        preferred_lang=row.preferred_lang,
        last_city=row.last_city,
        created_at=row.created_at,
        consent_at=row.consent_at,
        anonymized_at=row.anonymized_at,
    )


def to_doctor(row: Any) -> DoctorOut:
    return DoctorOut(
        id=row.id,
        email=row.email,
        full_name=row.full_name,
        clinic_name=row.clinic_name,
        specialization=row.specialization,
        city=row.city,
        pincode=row.pincode,
        address=row.address,
        google_maps_url=row.google_maps_url,
        consultation_fee=row.consultation_fee,
        booking_mode=row.booking_mode,
        working_days=list(row.working_days or []),
        open_time=to_hhmm(row.open_time) or "09:00",
        close_time=to_hhmm(row.close_time) or "18:00",
        avg_consult_minutes=row.avg_consult_minutes,
        is_accepting_bookings=row.is_accepting_bookings,
        current_serving_token=row.current_serving_token,
        created_at=row.created_at,
    )


def to_booking(row: Any) -> BookingOut:
    return BookingOut(
        id=row.id,
        patient_id=row.patient_id,
        doctor_id=row.doctor_id,
        booking_date=_iso(row.booking_date) or "",
        booking_type=row.booking_type,
        source=row.source,
        token_number=row.token_number,
        slot_time=to_hhmm(row.slot_time),
        symptoms_summary=row.symptoms_summary,
        status=row.status,
        attendee_name=row.attendee_name,
        booked_at=row.booked_at,
        checked_in_at=row.checked_in_at,
        called_at=row.called_at,
        created_at=row.created_at,
    )


def to_booking_with_doctor(row: Any, doctor: Any) -> BookingWithDoctor:
    return BookingWithDoctor(
        **to_booking(row).model_dump(),
        doctor=DoctorSummary(
            id=doctor.id,
            full_name=doctor.full_name,
            clinic_name=doctor.clinic_name,
            specialization=doctor.specialization,
            city=doctor.city,
            address=doctor.address,
            booking_mode=doctor.booking_mode,
        ),
    )


def to_confirmation(
    booking: Any,
    doctor: Any,
    *,
    estimated_wait_mins: int | None = None,
) -> BookingConfirmation:
    return BookingConfirmation(
        booking_id=booking.id,
        doctor_name=doctor.full_name,
        clinic_name=doctor.clinic_name,
        address=doctor.address,
        booking_type=booking.booking_type,
        booking_date=_iso(booking.booking_date) or "",
        token_number=booking.token_number,
        slot_time=to_hhmm(booking.slot_time),
        estimated_wait_mins=estimated_wait_mins,
        source=booking.source,
    )


def as_time(value: str | time | None) -> time | None:
    """Best-effort ``HH:MM`` parse used by future PATCH payloads."""
    from app.core.time import parse_hhmm

    if value is None:
        return None
    return parse_hhmm(value)


__all__ = [
    "BookingConfirmation",
    "BookingMode",
    "BookingOut",
    "BookingWithDoctor",
    "CheckinRequest",
    "CheckinStatus",
    "CheckinTicket",
    "DoctorOut",
    "DoctorSummary",
    "LoginRequest",
    "PatientAuthResponse",
    "PatientHistoryResponse",
    "PatientOut",
    "SignupRequest",
    "TranscriptOut",
    "as_time",
    "to_booking",
    "to_booking_with_doctor",
    "to_confirmation",
    "to_doctor",
    "to_patient",
]
