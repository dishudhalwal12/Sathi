"""SQLAlchemy ORM models.

Two generations of tables live here:

* **Clinic (PRD)** — ``patients``, ``doctors``, ``bookings``, ``call_transcripts``.
  These mirror ``database/init.sql`` 1:1. Postgres is the production store and its
  schema is owned by that SQL file; ``create_all`` only runs for SQLite so local
  development needs no database server.
* **Legacy companion chat** — ``sessions`` and ``messages``. Still used by the
  old ``/api/chat`` + ``/api/sessions`` routes; delete both when those routes are
  retired.

Rows are deliberately relationship-free (explicit queries, no lazy loading), which
keeps ``MissingGreenlet`` and N+1 hazards out of the async request path.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.core.time import today_ist


def utcnow() -> datetime:
    """Timezone-aware UTC timestamp used for all rows."""
    return datetime.now(UTC)


def new_uuid() -> str:
    """UUID as a string, so JSON responses need no conversion."""
    return str(uuid4())


def default_working_days() -> list[str]:
    """Clinic week used by the PRD seed data."""
    return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]


class Base(DeclarativeBase):
    """Declarative base for all Saathi tables."""


# ---------------------------------------------------------------------------
# Clinic domain (PRD §3)
# ---------------------------------------------------------------------------


class Patient(Base):
    """A patient identified by name + phone + the human-friendly ``user_code``."""

    __tablename__ = "patients"
    __table_args__ = (
        UniqueConstraint("phone", "full_name", name="uq_patients_phone_name"),
        Index("ix_patients_phone", "phone"),
    )

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_uuid)
    user_code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False)
    preferred_lang: Mapped[str] = mapped_column(String(10), default="hi-en", nullable=False)
    last_city: Mapped[str | None] = mapped_column(String(80))
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    anonymized_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid only
        return f"<Patient {self.user_code!r} {self.full_name!r}>"


class Doctor(Base):
    """A clinic profile plus its queue state (``current_serving_token``)."""

    __tablename__ = "doctors"
    __table_args__ = (Index("ix_doctors_city", "city", "specialization"),)

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(150), unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    clinic_name: Mapped[str] = mapped_column(String(160), nullable=False)
    specialization: Mapped[str] = mapped_column(String(100), nullable=False)
    city: Mapped[str] = mapped_column(String(80), nullable=False)
    pincode: Mapped[str] = mapped_column(String(12), nullable=False)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    google_maps_url: Mapped[str | None] = mapped_column(Text)
    consultation_fee: Mapped[int] = mapped_column(Integer, default=500, nullable=False)
    booking_mode: Mapped[str] = mapped_column(String(20), default="TOKEN", nullable=False)
    # TEXT[] on Postgres, JSON on SQLite — same Python list either way.
    working_days: Mapped[list[str]] = mapped_column(
        ARRAY(Text).with_variant(JSON(), "sqlite"),
        default=default_working_days,
        nullable=False,
    )
    open_time: Mapped[time] = mapped_column(Time, default=time(9, 0), nullable=False)
    close_time: Mapped[time] = mapped_column(Time, default=time(18, 0), nullable=False)
    avg_consult_minutes: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    is_accepting_bookings: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=text("true"), nullable=False
    )
    current_serving_token: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid only
        return f"<Doctor {self.full_name!r} {self.booking_mode}>"


class Booking(Base):
    """One visit: a daily token (TOKEN clinic) or a scheduled slot (APPOINTMENT)."""

    __tablename__ = "bookings"
    __table_args__ = (
        # The queue invariant: a token is unique per doctor per day.
        UniqueConstraint("doctor_id", "booking_date", "token_number", name="uq_bookings_token"),
        CheckConstraint(
            "(booking_type = 'TOKEN' AND token_number IS NOT NULL) "
            "OR (booking_type = 'APPOINTMENT' AND slot_time IS NOT NULL)",
            name="ck_bookings_shape",
        ),
        Index("ix_bookings_doctor_date", "doctor_id", "booking_date"),
        Index("ix_bookings_patient", "patient_id", "booking_date"),
        Index("ix_bookings_status", "doctor_id", "status"),
        # One holder per slot: partial, so token rows (slot_time NULL) are exempt.
        Index(
            "uq_bookings_slot",
            "doctor_id",
            "booking_date",
            "slot_time",
            unique=True,
            postgresql_where=text("booking_type = 'APPOINTMENT' AND status <> 'CANCELLED'"),
            sqlite_where=text("booking_type = 'APPOINTMENT' AND status <> 'CANCELLED'"),
        ),
    )

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_uuid)
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"), nullable=False
    )
    doctor_id: Mapped[str] = mapped_column(
        ForeignKey("doctors.id", ondelete="CASCADE"), nullable=False
    )
    # IST date: a 1 am booking belongs to the doctor's day, not UTC's.
    booking_date: Mapped[date] = mapped_column(Date, default=today_ist, nullable=False)
    booking_type: Mapped[str] = mapped_column(String(20), nullable=False)
    source: Mapped[str] = mapped_column(String(20), nullable=False)
    token_number: Mapped[int | None] = mapped_column(Integer)
    slot_time: Mapped[time | None] = mapped_column(Time)
    symptoms_summary: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="CONFIRMED", nullable=False)
    attendee_name: Mapped[str | None] = mapped_column(String(120))
    booked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )
    checked_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid only
        token = f"#{self.token_number}" if self.token_number else self.slot_time
        return f"<Booking {self.booking_type} {token} {self.status}>"


class CallTranscript(Base):
    """A saved voice/text conversation, shown in the doctor's "Patients & Calls"."""

    __tablename__ = "call_transcripts"
    __table_args__ = (
        Index("ix_transcripts_patient", "patient_id", "created_at"),
        Index("ix_transcripts_booking", "booking_id"),
    )

    id: Mapped[str] = mapped_column(Uuid(as_uuid=False), primary_key=True, default=new_uuid)
    patient_id: Mapped[str] = mapped_column(
        ForeignKey("patients.id", ondelete="CASCADE"), nullable=False
    )
    doctor_id: Mapped[str | None] = mapped_column(ForeignKey("doctors.id", ondelete="SET NULL"))
    booking_id: Mapped[str | None] = mapped_column(ForeignKey("bookings.id", ondelete="SET NULL"))
    # [{role, text, lang, ts}] — JSONB on Postgres, JSON on SQLite.
    messages: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"), default=list, nullable=False
    )
    summary: Mapped[str | None] = mapped_column(Text)
    emergency_triggered: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default=text("false"), nullable=False
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, nullable=False
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid only
        return f"<CallTranscript {self.id!r} emergency={self.emergency_triggered}>"


# ---------------------------------------------------------------------------
# Legacy companion chat (pre-clinic). Remove with /api/chat and /api/sessions.
# ---------------------------------------------------------------------------


class Session(Base):
    """A conversation thread; ``id`` is a UUID string so it is URL-safe."""

    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    title: Mapped[str] = mapped_column(String(200), default="New chat", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False, index=True
    )


class Message(Base):
    """A single user or assistant turn inside a :class:`Session`."""

    __tablename__ = "messages"
    __table_args__ = (Index("ix_messages_session_created", "session_id", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    session_id: Mapped[str] = mapped_column(
        ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid only
        return f"<Message id={self.id!r} role={self.role!r} session_id={self.session_id!r}>"
