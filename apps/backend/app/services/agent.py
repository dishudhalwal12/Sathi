"""The receptionist brain.

Two paths, one interface:

* **LLM path** — when ``OPENROUTER_API_KEY`` is set the agent can be extended to
  tool-calling. Not wired yet (P1 in the plan); the deterministic path already
  satisfies the zero-key judge requirement.
* **Deterministic path** — a small state machine that works with no key, no
  network and no model weights. It understands city, speciality, confirmation and
  emergency keywords in Hindi / English / Hinglish, and books a real row.

Every booking goes through :func:`app.services.clinic.create_checkin` with the
right ``source``, so the queue rules (unique tokens, slot conflicts) apply to
voice bookings exactly as they do to the QR page.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Booking, Doctor, Patient
from app.services import clinic, safety

logger = logging.getLogger(__name__)

CITIES = {
    "jaipur": "Jaipur",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "mumbai": "Mumbai",
    "bangalore": "Bengaluru",
    "bengaluru": "Bengaluru",
    "pune": "Pune",
    "hyderabad": "Hyderabad",
    "जयपुर": "Jaipur",
    "दिल्ली": "Delhi",
    "मुंबई": "Mumbai",
    "बेंगलुरु": "Bengaluru",
    "बैंगलोर": "Bengaluru",
    "पुणे": "Pune",
    "हैदराबाद": "Hyderabad",
}

SPECIALITIES = {
    "dentist": "Dentist",
    "dental": "Dentist",
    "dant": "Dentist",
    "daant": "Dentist",
    "tooth": "Dentist",
    "teeth": "Dentist",
    "heart": "Cardiologist",
    "cardio": "Cardiologist",
    "dil": "Cardiologist",
    "skin": "Dermatologist",
    "derma": "Dermatologist",
    "twacha": "Dermatologist",
    "rash": "Dermatologist",
    "child": "Pediatrician",
    "children": "Pediatrician",
    "bachcha": "Pediatrician",
    "bacche": "Pediatrician",
    "pediatric": "Pediatrician",
    "general": "General Physician",
    "physician": "General Physician",
    "bukhar": "General Physician",
    "fever": "General Physician",
    "sardi": "General Physician",
    "khansi": "General Physician",
    "देंटिस्ट": "Dentist",
    "दंत": "Dentist",
    "दांत": "Dentist",
    "दाँत": "Dentist",
    "दिल": "Cardiologist",
    "हृदय": "Cardiologist",
    "त्वचा": "Dermatologist",
    "चमड़ी": "Dermatologist",
    "दाने": "Dermatologist",
    "खुजली": "Dermatologist",
    "बच्चा": "Pediatrician",
    "बच्चे": "Pediatrician",
    "बच्चों": "Pediatrician",
    "बुखार": "General Physician",
    "खांसी": "General Physician",
    "सर्दी": "General Physician",
}

CONFIRM = (
    "haan",
    "han",
    "yes",
    "confirm",
    "theek",
    "thik",
    "ok",
    "okay",
    "book",
    "kar do",
    "कर दो",
    "करदो",
    "हाँ",
    "हां",
    "ठीक",
    "बुक",
    "कन्फर्म",
    "हो गया",
)
DENY = ("nahi", "nahin", "no ", "cancel", "mat karo", "नहीं", "मत करो", "रद्द")

GREETING = (
    "Namaste! Main Saathi hoon. Aap kis doctor se milna chahte hain — "
    "general physician, dentist, skin, heart ya bachchon ke doctor?"
)


@dataclass
class AgentReply:
    """One turn of the receptionist."""

    message: str
    booking: Booking | None = None
    doctor: Doctor | None = None
    emergency: bool = False
    dial: str | None = None
    state: dict[str, Any] = field(default_factory=dict)


def _find(text: str, table: dict[str, str]) -> str | None:
    lowered = text.lower()
    for word, value in table.items():
        if re.search(rf"\b{re.escape(word)}\b", lowered):
            return value
    return None


def _is_confirmation(text: str) -> bool:
    lowered = f" {text.lower()} "
    return any(word in lowered for word in CONFIRM)


def _is_denial(text: str) -> bool:
    lowered = f" {text.lower()} "
    return any(word in lowered for word in DENY)


async def _find_doctors(
    session: AsyncSession,
    *,
    city: str | None,
    specialization: str | None,
    limit: int = 2,
) -> list[Doctor]:
    statement = select(Doctor).where(Doctor.is_accepting_bookings.is_(True))
    if city:
        statement = statement.where(Doctor.city == city)
    if specialization:
        statement = statement.where(Doctor.specialization == specialization)
    statement = statement.order_by(Doctor.city, Doctor.full_name).limit(limit)
    result = await session.execute(statement)
    return list(result.scalars().all())


def _offer(doctor: Doctor) -> str:
    mode = "token" if doctor.booking_mode == "TOKEN" else "appointment"
    return (
        f"{doctor.full_name}, {doctor.clinic_name}, {doctor.city}. "
        f"Fee {doctor.consultation_fee} rupaye, {mode} system. Book karun?"
    )


def _confirmation(doctor: Doctor, booking: Booking) -> str:
    when = (
        f"Token number {booking.token_number}"
        if booking.token_number is not None
        else f"Aapka appointment {booking.slot_time.strftime('%H:%M')} baje"
    )
    return f"{when} confirm ho gaya. {doctor.clinic_name}, {doctor.address}. Jaldi aayein."


class ReceptionistAgent:
    """Deterministic clinic receptionist with per-call state."""

    def __init__(self, patient: Patient, *, is_postgres: bool) -> None:
        self.patient = patient
        self.is_postgres = is_postgres
        self.city: str | None = patient.last_city
        self.specialization: str | None = None
        self.symptoms: str | None = None
        self.offered: Doctor | None = None

    def greeting(self) -> str:
        first = (self.patient.full_name or "").split(" ")[0]
        prefix = f"Namaste {first} ji! " if first else "Namaste! "
        return prefix + GREETING.removeprefix("Namaste! ")

    async def respond(self, session: AsyncSession, text: str, lang: str = "hi-en") -> AgentReply:
        """Turn one utterance into a reply, booking the appointment when confirmed."""
        clean = (text or "").strip()
        if not clean:
            return AgentReply("Sorry, main sun nahi paaya. Phir se boliye?", state=self._state())

        # 1) Safety first: never let a booking flow swallow an emergency.
        if safety.detect_emergency(clean):
            return AgentReply(
                safety.emergency_reply(lang),
                emergency=True,
                dial=safety.emergency_dial(),
                state=self._state(),
            )

        # 2) Existing offer + explicit confirmation -> book it.
        if self.offered is not None and _is_confirmation(clean) and not _is_denial(clean):
            return await self._book(session, self.offered)

        # 3) A new (or corrected) request.
        city = _find(clean, CITIES)
        specialization = _find(clean, SPECIALITIES)
        if city:
            self.city = city
        if specialization:
            self.specialization = specialization
        if not specialization and not city and self.symptoms is None:
            self.symptoms = clean[:300]

        if self.specialization is None:
            return AgentReply(
                "Theek hai. Kis tarah ke doctor chahiye — general physician, dentist, "
                "skin, heart ya bachchon ke specialist?",
                state=self._state(),
            )

        matches = await _find_doctors(
            session, city=self.city, specialization=self.specialization
        )
        if not matches and self.city:
            # Widen to the speciality anywhere before giving up.
            matches = await _find_doctors(session, city=None, specialization=self.specialization)

        if not matches:
            self.specialization = None
            return AgentReply(
                "Us city me is waqt koi doctor available nahi hai. "
                "Kaunsa sheher chahiye — Jaipur, Delhi ya koi aur?",
                state=self._state(),
            )

        self.offered = matches[0]
        return AgentReply(_offer(self.offered), doctor=self.offered, state=self._state())

    async def _book(self, session: AsyncSession, doctor: Doctor) -> AgentReply:
        try:
            booking, _patient, wait = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name=self.patient.full_name,
                phone=self.patient.phone,
                symptoms_summary=self.symptoms,
                is_postgres=self.is_postgres,
                source="ONLINE_VOICE",
                checked_in=False,
            )
        except Exception as exc:  # noqa: BLE001 - surfaced to the caller as a reply
            logger.warning("Agent could not book with %s: %s", doctor.id, exc)
            return AgentReply(
                "Sorry, booking nahi ho paayi. Front desk se baat karein ya thodi der baad try karein.",
                state=self._state(),
            )

        self.offered = None
        wait_text = f" Andaza {wait} minute ka wait hai." if wait else ""
        return AgentReply(
            _confirmation(doctor, booking) + wait_text,
            booking=booking,
            doctor=doctor,
            state=self._state(),
        )

    def _state(self) -> dict[str, Any]:
        return {
            "city": self.city,
            "specialization": self.specialization,
            "offered_doctor_id": self.offered.id if self.offered else None,
        }


__all__ = ["CITIES", "GREETING", "SPECIALITIES", "AgentReply", "ReceptionistAgent"]
