"""Real LLM receptionist with tool calling (OpenCode Go / OpenRouter).

The deterministic :class:`~app.services.agent.ReceptionistAgent` remains the
zero-key fallback. When a provider key is configured this service gives the
model four scoped tools and a strict clinic prompt, then returns the same
:class:`AgentReply` the voice socket already understands.

Security rule: the patient id comes from the authenticated voice session and is
never a model-visible tool argument.
"""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import AsyncIterator
from typing import Any

from openai import AsyncOpenAI
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.time import parse_hhmm, today_ist
from app.db.models import Booking, Doctor, Patient
from app.schemas.clinic import to_confirmation
from app.services import clinic, safety
from app.services.agent import CITIES, SPECIALITIES, AgentReply, _find, _is_confirmation

logger = logging.getLogger(__name__)

MAX_TOOL_HOPS = 4

SYSTEM_PROMPT = """\
You are Saathi, a warm, concise Indian clinic receptionist speaking on a phone call.

Language: mirror the patient's language. Hindi, English, or natural Hinglish. Keep every
reply to at most 30 spoken words, ideally one or two short sentences. Use plain text only:
no markdown, emoji, bullet points, or stage directions.

Medical safety: never diagnose, never prescribe medicine, never guess a dosage. If the patient
describes chest pain, severe breathing trouble, heavy bleeding, unconsciousness, stroke or a
seizure, stop the booking flow and tell them to call 108 or 112 or go to the nearest emergency
department.

Booking flow:
1. Understand the symptom/speciality and the city.
2. If preloaded clinic data is provided below, use it and do not call search_doctors. Otherwise
   call search_doctors before offering a clinic. Offer at most two options with the fee and
   whether it is a token queue or an appointment.
3. Call check_availability only if the patient asks for more slots or a different day; preloaded
   data already includes today's next token or the next free slots.
4. Ask for confirmation, then call create_booking. Never invent a token number, slot, address or
   fee; only use tool results.
5. If the patient confirms without choosing a time, book the earliest available slot (or the
   next token) instead of asking again.
6. After a successful booking, clearly say the token number or slot time, the clinic name and
   address, and the approximate wait when known.
7. If the patient asks about past visits, call get_patient_history.

The current date is {today} (Asia/Kolkata). The patient's name is {patient_name}. Their stored
city is {city}. Do not ask for a patient id or phone number; the session already knows them.
"""

TOOLS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_doctors",
            "description": "Find up to three clinics accepting bookings, optionally by city and speciality.",
            "parameters": {
                "type": "object",
                "properties": {
                    "city": {"type": "string", "description": "Jaipur, Delhi, ..."},
                    "specialization": {
                        "type": "string",
                        "description": "General Physician, Dentist, Cardiologist, Dermatologist, Pediatrician",
                    },
                    "booking_mode": {"type": "string", "enum": ["TOKEN", "APPOINTMENT"]},
                },
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "check_availability",
            "description": "Check today's next token or free appointment slots for one clinic.",
            "parameters": {
                "type": "object",
                "properties": {
                    "doctor_id": {"type": "string"},
                },
                "required": ["doctor_id"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "create_booking",
            "description": "Book the next token or earliest free slot for this patient. Only after confirmation.",
            "parameters": {
                "type": "object",
                "properties": {
                    "doctor_id": {"type": "string"},
                    "slot_time": {
                        "type": "string",
                        "description": "Optional HH:MM appointment slot chosen by the patient.",
                    },
                    "symptoms_summary": {"type": "string", "description": "Short symptom summary"},
                },
                "required": ["doctor_id"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_patient_history",
            "description": "Return this patient's recent bookings. No arguments.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
]


def _doctor_payload(doctor: Doctor) -> dict[str, Any]:
    return {
        "doctor_id": doctor.id,
        "full_name": doctor.full_name,
        "clinic_name": doctor.clinic_name,
        "specialization": doctor.specialization,
        "city": doctor.city,
        "address": doctor.address,
        "consultation_fee": doctor.consultation_fee,
        "booking_mode": doctor.booking_mode,
        "open_time": doctor.open_time.strftime("%H:%M"),
        "close_time": doctor.close_time.strftime("%H:%M"),
    }


def _booking_payload(booking: Booking) -> dict[str, Any]:
    return {
        "booking_id": booking.id,
        "booking_date": booking.booking_date.isoformat(),
        "booking_type": booking.booking_type,
        "token_number": booking.token_number,
        "slot_time": booking.slot_time.strftime("%H:%M") if booking.slot_time else None,
        "status": booking.status,
    }


class ClinicLLMService:
    """OpenAI-compatible tool-calling loop for the clinic receptionist."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: AsyncOpenAI | None = None
        self._session_id = f"ses_{uuid.uuid4().hex}"

    @property
    def configured(self) -> bool:
        return self._settings.llm_configured

    def _get_client(self) -> AsyncOpenAI:
        if self._client is None:
            self._client = AsyncOpenAI(
                api_key=self._settings.resolved_llm_api_key,
                base_url=self._settings.resolved_llm_base_url,
                timeout=self._settings.llm_timeout_s,
                max_retries=1,
                default_headers=self._settings.llm_default_headers,
            )
        return self._client

    async def complete_text(
        self,
        *,
        system: str,
        user: str,
        max_tokens: int = 400,
        temperature: float = 0.0,
    ) -> str | None:
        """One short, tool-free completion.

        Used by the doctor command parser, which needs a single JSON answer rather
        than a streamed conversation. Returns ``None`` when the provider fails —
        the caller keeps its deterministic result in that case.
        """
        try:
            response = await self._get_client().chat.completions.create(
                model=self._settings.resolved_llm_model,
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                temperature=temperature,
                max_tokens=max_tokens,
                extra_headers={"x-opencode-session": self._session_id},
                extra_body=self._settings.llm_extra_body,
            )
        except Exception:
            logger.warning("Clinic LLM completion failed", exc_info=True)
            return None
        if not response.choices:
            return None
        return (response.choices[0].message.content or "").strip() or None

    async def respond(
        self,
        session: AsyncSession,
        patient: Patient,
        text: str,
        lang: str,
        history: list[dict[str, Any]],
        context: dict[str, Any] | None = None,
    ) -> AgentReply:
        """Return the complete reply (text callers)."""
        reply: AgentReply | None = None
        async for event in self.stream_reply(session, patient, text, lang, history, context):
            if event["type"] == "final":
                reply = event["reply"]
        if reply is None:  # pragma: no cover - stream_reply always ends with final
            return AgentReply("Theek hai. Kuch aur chahiye?")
        return reply

    async def stream_reply(
        self,
        session: AsyncSession,
        patient: Patient,
        text: str,
        lang: str,
        history: list[dict[str, Any]],
        context: dict[str, Any] | None = None,
    ) -> AsyncIterator[dict[str, Any]]:
        """Stream model tokens, then one ``{"type": "final", "reply": ...}``.

        Streaming is what makes the voice call feel live: the caller hears the
        first sentence while the model is still writing the second. Tool-call
        turns are still resolved before any text is generated, so booking
        numbers and fees are never invented.
        """
        clean = (text or "").strip()
        context = context if context is not None else {}
        if not clean:
            yield {"type": "final", "reply": AgentReply("Sorry, main sun nahi paaya. Phir se boliye?")}
            return

        if safety.detect_emergency(clean):
            yield {
                "type": "final",
                "reply": AgentReply(
                    safety.emergency_reply(lang),
                    emergency=True,
                    dial=safety.emergency_dial(),
                ),
            }
            return

        messages: list[dict[str, Any]] = [
            {
                "role": "system",
                "content": SYSTEM_PROMPT.format(
                    today=today_ist().isoformat(),
                    patient_name=patient.full_name,
                    city=patient.last_city or "unknown",
                ),
            }
        ]
        offered = context.get("offered_doctor")
        if offered and _is_confirmation(clean):
            yield {"type": "final", "reply": await self._book_offered(session, patient, offered)}
            return

        preloaded = await self._preload_clinics(session, patient, clean)
        if preloaded:
            context["offered_doctor"] = preloaded[0]
            messages.append(
                {
                    "role": "system",
                    "content": "Preloaded clinic data for this turn (use directly, do not call "
                    "search_doctors unless the patient changes city or speciality): "
                    + json.dumps(preloaded, ensure_ascii=False, default=str),
                }
            )
        for turn in history[-12:]:
            role = turn.get("role")
            content = (turn.get("text") or "").strip()
            if role in {"user", "assistant"} and content:
                messages.append({"role": role, "content": content})
        if not history or (history[-1].get("text") or "").strip() != clean:
            messages.append({"role": "user", "content": clean})

        last_booking: Booking | None = None
        last_doctor: Doctor | None = None
        last_text = ""

        for hop in range(MAX_TOOL_HOPS):
            logger.info(
                "Clinic LLM hop %s (%s/%s, history=%s, stream=1)",
                hop + 1,
                self._settings.resolved_llm_provider,
                self._settings.resolved_llm_model,
                len(messages),
            )
            kwargs: dict[str, Any] = {
                "model": self._settings.resolved_llm_model,
                "messages": messages,
                "temperature": 0.3,
                "max_tokens": self._settings.clinic_llm_max_tokens,
                "extra_headers": {"x-opencode-session": self._session_id},
                "extra_body": self._settings.llm_extra_body,
                "stream": True,
            }
            # With preloaded clinic data the model must answer, not spend a
            # round-trip calling search_doctors/check_availability again.
            if not preloaded:
                kwargs["tools"] = TOOLS
                kwargs["tool_choice"] = "auto"

            stream = await self._get_client().chat.completions.create(**kwargs)
            content_parts: list[str] = []
            tool_calls: dict[int, dict[str, str]] = {}

            async for chunk in stream:
                if not chunk.choices:
                    continue
                delta = chunk.choices[0].delta
                if delta is None:
                    continue
                content = getattr(delta, "content", None)
                if content:
                    content_parts.append(content)
                    yield {"type": "delta", "text": content}
                for call in getattr(delta, "tool_calls", None) or []:
                    index = int(getattr(call, "index", 0) or 0)
                    entry = tool_calls.setdefault(
                        index, {"id": "", "name": "", "arguments": ""}
                    )
                    if getattr(call, "id", None):
                        entry["id"] = str(call.id)
                    function = getattr(call, "function", None)
                    if function is not None:
                        if getattr(function, "name", None):
                            entry["name"] += str(function.name)
                        if getattr(function, "arguments", None):
                            entry["arguments"] += str(function.arguments)

            last_text = "".join(content_parts).strip()
            if not tool_calls:
                break

            ordered = [tool_calls[index] for index in sorted(tool_calls)]
            messages.append(
                {
                    "role": "assistant",
                    "content": last_text,
                    "tool_calls": [
                        {
                            "id": tool["id"] or f"call_{index}",
                            "type": "function",
                            "function": {
                                "name": tool["name"],
                                "arguments": tool["arguments"] or "{}",
                            },
                        }
                        for index, tool in enumerate(ordered)
                    ],
                }
            )

            logger.info(
                "Clinic LLM requested tools: %s",
                [tool["name"] for tool in ordered],
            )
            for index, tool in enumerate(ordered):
                try:
                    arguments = json.loads(tool["arguments"] or "{}")
                except json.JSONDecodeError:
                    arguments = {}
                try:
                    result = await self._execute_tool(
                        session, patient, tool["name"], arguments
                    )
                except Exception as exc:  # noqa: BLE001 - fed back to the model
                    logger.warning("Clinic tool %s failed: %s", tool["name"], exc)
                    result = {"error": str(exc)}
                if isinstance(result, dict) and result.get("_booking"):
                    last_booking = result.pop("_booking")
                    last_doctor = result.pop("_doctor")
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": tool["id"] or f"call_{index}",
                        "content": json.dumps(result, ensure_ascii=False, default=str),
                    }
                )

            if hop == MAX_TOOL_HOPS - 1:
                last_text = last_text or "Theek hai, main aapki booking complete kar rahi hoon."

        if not last_text:
            last_text = "Theek hai. Kuch aur chahiye?"

        yield {
            "type": "final",
            "reply": AgentReply(
                last_text,
                booking=last_booking,
                doctor=last_doctor,
                state={
                    "provider": self._settings.resolved_llm_provider,
                    "session_id": self._session_id,
                },
            ),
        }

    async def _book_offered(
        self, session: AsyncSession, patient: Patient, offered: dict[str, Any]
    ) -> AgentReply:
        """Fast confirmation path: no extra LLM round-trip after 'haan'."""
        try:
            doctor = await clinic.get_doctor(session, str(offered.get("doctor_id")))
            booking, _, wait = await clinic.create_checkin(
                session,
                doctor=doctor,
                full_name=patient.full_name,
                phone=patient.phone,
                symptoms_summary=offered.get("specialization"),
                is_postgres=not self._settings.is_sqlite,
                source="ONLINE_VOICE",
                checked_in=False,
            )
        except Exception as exc:  # noqa: BLE001 - spoken fallback
            logger.warning("Fast booking failed: %s", exc)
            return AgentReply(
                "Sorry, booking nahi ho paayi. Front desk se baat karein ya thodi der baad try karein."
            )
        if booking.token_number is not None:
            text = (
                f"Token number {booking.token_number} confirm ho gaya. "
                f"{doctor.clinic_name}, {doctor.address}. "
                + (f"Lagbhag {wait} minute ka wait hai." if wait else "")
            )
        else:
            slot = booking.slot_time.strftime("%H:%M") if booking.slot_time else ""
            text = (
                f"Aapka appointment {slot} baje confirm hai. "
                f"{doctor.clinic_name}, {doctor.address}."
            )
        return AgentReply(text, booking=booking, doctor=doctor)

    async def _preload_clinics(
        self, session: AsyncSession, patient: Patient, text: str
    ) -> list[dict[str, Any]]:
        """Prefetch doctors/slots so the first turn needs one LLM call, not three."""
        city = _find(text, CITIES) or patient.last_city
        specialization = _find(text, SPECIALITIES)
        if not specialization:
            return []
        statement = select(Doctor).where(Doctor.is_accepting_bookings.is_(True))
        statement = statement.where(Doctor.specialization.ilike(specialization))
        if city:
            statement = statement.where(Doctor.city.ilike(city))
        rows = list((await session.execute(statement.order_by(Doctor.full_name).limit(2))).scalars().all())
        if not rows and city:
            rows = list(
                (
                    await session.execute(
                        select(Doctor)
                        .where(Doctor.is_accepting_bookings.is_(True))
                        .where(Doctor.specialization.ilike(specialization))
                        .order_by(Doctor.full_name)
                        .limit(2)
                    )
                ).scalars().all()
            )
        result: list[dict[str, Any]] = []
        for doctor in rows:
            item = _doctor_payload(doctor)
            if doctor.booking_mode == "TOKEN":
                highest = await session.scalar(
                    select(func.max(Booking.token_number)).where(
                        Booking.doctor_id == doctor.id,
                        Booking.booking_date == today_ist(),
                    )
                )
                next_token = (highest or 0) + 1
                item["next_token_number"] = next_token
                item["estimated_wait_mins"] = clinic.estimate_wait(doctor, next_token)
            else:
                payload = await clinic.appointments_payload(session, doctor, today_ist())
                item["next_slots"] = [
                    slot["time"] for slot in payload["slots"] if slot["status"] == "available"
                ][:3]
            result.append(item)
        return result

    async def _execute_tool(
        self,
        session: AsyncSession,
        patient: Patient,
        name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        if name == "search_doctors":
            return await self._search_doctors(session, arguments)
        if name == "check_availability":
            return await self._check_availability(session, arguments)
        if name == "create_booking":
            return await self._create_booking(session, patient, arguments)
        if name == "get_patient_history":
            return await self._history(session, patient)
        return {"error": f"Unknown tool: {name}"}

    async def _search_doctors(
        self, session: AsyncSession, arguments: dict[str, Any]
    ) -> dict[str, Any]:
        statement = select(Doctor).where(Doctor.is_accepting_bookings.is_(True))
        city = (arguments.get("city") or "").strip()
        specialization = (arguments.get("specialization") or "").strip()
        mode = (arguments.get("booking_mode") or "").strip()
        if city:
            statement = statement.where(Doctor.city.ilike(city))
        if specialization:
            statement = statement.where(Doctor.specialization.ilike(specialization))
        if mode in {"TOKEN", "APPOINTMENT"}:
            statement = statement.where(Doctor.booking_mode == mode)
        rows = list((await session.execute(statement.order_by(Doctor.city, Doctor.full_name).limit(3))).scalars().all())
        if not rows and city:
            # Widen to the speciality anywhere, and tell the model why.
            fallback = select(Doctor).where(Doctor.is_accepting_bookings.is_(True))
            if specialization:
                fallback = fallback.where(Doctor.specialization.ilike(specialization))
            if mode in {"TOKEN", "APPOINTMENT"}:
                fallback = fallback.where(Doctor.booking_mode == mode)
            rows = list((await session.execute(fallback.order_by(Doctor.city, Doctor.full_name).limit(3))).scalars().all())
            if rows:
                return {
                    "doctors": [_doctor_payload(doctor) for doctor in rows],
                    "note": f"No matching clinic in {city}; showing the nearest available clinics elsewhere.",
                }
        if not rows:
            return {"doctors": [], "message": "No clinic matches; ask for another city or speciality."}
        return {"doctors": [_doctor_payload(doctor) for doctor in rows]}

    async def _check_availability(
        self, session: AsyncSession, arguments: dict[str, Any]
    ) -> dict[str, Any]:
        doctor_id = (arguments.get("doctor_id") or "").strip()
        if not doctor_id:
            return {"error": "doctor_id is required"}
        doctor = await clinic.get_doctor(session, doctor_id)
        day = today_ist()
        if doctor.booking_mode == "TOKEN":
            highest = await session.scalar(
                select(func.max(Booking.token_number)).where(
                    Booking.doctor_id == doctor.id,
                    Booking.booking_date == day,
                )
            )
            next_token = (highest or 0) + 1
            return {
                "doctor": _doctor_payload(doctor),
                "next_token_number": next_token,
                "current_serving_token": doctor.current_serving_token,
                "estimated_wait_mins": clinic.estimate_wait(doctor, next_token),
                "mode": "TOKEN",
            }
        payload = await clinic.appointments_payload(session, doctor, day)
        available = [slot for slot in payload["slots"] if slot["status"] == "available"][:5]
        return {
            "doctor": _doctor_payload(doctor),
            "available_slots": available,
            "mode": "APPOINTMENT",
        }

    async def _create_booking(
        self, session: AsyncSession, patient: Patient, arguments: dict[str, Any]
    ) -> dict[str, Any]:
        doctor_id = (arguments.get("doctor_id") or "").strip()
        if not doctor_id:
            return {"error": "doctor_id is required"}
        doctor = await clinic.get_doctor(session, doctor_id)
        preferred_slot = None
        if arguments.get("slot_time"):
            try:
                preferred_slot = parse_hhmm(str(arguments["slot_time"]))
            except (TypeError, ValueError):
                return {"error": "slot_time must be HH:MM"}
        booking, _, wait = await clinic.create_checkin(
            session,
            doctor=doctor,
            full_name=patient.full_name,
            phone=patient.phone,
            symptoms_summary=(arguments.get("symptoms_summary") or None),
            is_postgres=not self._settings.is_sqlite,
            source="ONLINE_VOICE",
            checked_in=False,
            preferred_slot=preferred_slot,
        )
        confirmation = to_confirmation(booking, doctor, estimated_wait_mins=wait)
        return {
            "booking": _booking_payload(booking),
            "confirmation": confirmation.model_dump(),
            "estimated_wait_mins": wait,
            "_booking": booking,
            "_doctor": doctor,
        }

    async def _history(self, session: AsyncSession, patient: Patient) -> dict[str, Any]:
        rows = await clinic.patient_bookings(session, patient.id, limit=5)
        return {
            "bookings": [
                {
                    "booking": _booking_payload(booking),
                    "doctor": {
                        "full_name": doctor.full_name,
                        "clinic_name": doctor.clinic_name,
                        "address": doctor.address,
                    },
                }
                for booking, doctor in rows
            ]
        }


__all__ = ["SYSTEM_PROMPT", "TOOLS", "ClinicLLMService"]
