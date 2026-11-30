/**
 * Deterministic receptionist used by the mock voice transport.
 *
 * The real agent lives in Person 1's `agent.py` (OpenRouter + zero-key state
 * machine). This is a scripted Hinglish equivalent with the same booking flow:
 * greeting → symptom → doctor match → confirmation → booking, with an
 * emergency short-circuit that mirrors the backend's fail-safe rule.
 */

import { createMockBooking, findDoctor } from "@/lib/mock/db";
import type { BookingConfirmation, Doctor, Language, Patient } from "@/lib/types";
import { detectLanguage, firstName, formatBookingDate, formatSlotTime } from "@/lib/utils";

type PatientLike = Pick<Patient, "full_name" | "last_city">;

interface SpecialtyMatch {
  specialization: string;
  summary: string;
  keys: RegExp;
}

const SPECIALTY_MATCHES: SpecialtyMatch[] = [
  {
    specialization: "Dentist",
    summary: "Dental pain / cleaning",
    keys: /(dant|daant|tooth|teeth|dental|dentist|दांत|दाँत|दात|cavity|filling|crown|molar)/i,
  },
  {
    specialization: "Dermatologist",
    summary: "Skin concern",
    keys: /(skin|twacha|chamdi|rash|acne|pimple|दाने|दाना|खुजली|itch|eczema|allergy|jaamun)/i,
  },
  {
    specialization: "Pediatrician",
    summary: "Child health",
    keys: /(bacch|bachche|bachcha|baby|child|kid|बच्चा|बच्चे|बच्चों|pediatric|shishu)/i,
  },
  {
    specialization: "Cardiologist",
    summary: "Heart / blood pressure",
    keys: /(heart|dil|dhadkan|दिल|धड़कन|bp|blood pressure|cholesterol|cardi)/i,
  },
  {
    specialization: "General Physician",
    summary: "General consultation",
    keys: /(bukhar|fever|khansi|cough|sardi|cold|kamzori|weakness|infection|general|checkup|check-up|बुखार|खांसी|जुकाम)/i,
  },
];

const GENERAL_SUMMARY = "General consultation";

/** Strong emergency signals — never suppressed, always fail-safe. */
const EMERGENCY_PATTERNS: RegExp[] = [
  /(chest pain|seene mein dard|seene me dard|सीने में दर्द|heart attack|dil ka daura)/i,
  /(saans nahi|saans nahin|sans nahi|breathless|breathing difficulty|shortness of breath|दम घुट|सांस नहीं)/i,
  /(behosh|unconscious|faint ho|बेहोश)/i,
  /(khoon bah|bleeding heavily|heavy bleeding|blood loss|खून बह)/i,
  /(stroke|paralysis|lakwa|seizure|mirgi|fits|मिर्गी)/i,
];

/** Negation words only suppress a flag inside their own clause. */
const NEGATION = /\b(nahi|nahin|no|not|mat|bina|without)\b/i;

/** These phrases are already negative states; a "nahi" elsewhere cannot flip them. */
const INHERENT_NEGATIVE =
  /(saans nahi|saans nahin|breathless|breathing difficulty|shortness of breath|unconscious|behosh|khoon bah|bleeding|बेहोश|सांस नहीं)/i;

function clauses(text: string): string[] {
  return text
    .split(/[,;।.!?]|\b(?:lekin|par|but|aur|and|phir)\b/i)
    .map((clause) => clause.trim())
    .filter(Boolean);
}

/**
 * Clause-scoped, fail-safe emergency detection.
 *
 * "chest pain nahi, gas hai" is suppressed, but
 * "chest pain nahi hai lekin saans nahi aa rahi" still triggers on the second
 * clause, and "chest pain hai, ilaaj nahi hua" triggers on the first. Person 1
 * owns the production filter; these regression cases mirror PRD_REVIEW_v3 P1-A.
 */
export function detectEmergency(text: string): boolean {
  return EMERGENCY_PATTERNS.some((pattern) =>
    clauses(text).some((clause) => {
      if (!pattern.test(clause)) return false;
      if (INHERENT_NEGATIVE.test(clause)) return true;
      return !NEGATION.test(clause);
    }),
  );
}

function matchSpecialty(text: string): SpecialtyMatch | null {
  return SPECIALTY_MATCHES.find((match) => match.keys.test(text)) ?? null;
}

function affirmative(text: string): boolean {
  if (/\b(nahi|nahin|no|not now|mat|baad mein|later|cancel)\b/i.test(text)) return false;
  return /\b(haan|ha|yes|ok|okay|theek|thik|book|kar do|kardo|confirm|chalega|sure|please|kijiye|kar dijiye)\b/i.test(
    text,
  );
}

function decline(text: string): boolean {
  return /\b(nahi|nahin|no|not now|mat|baad mein|later|cancel|dusra|another)\b/i.test(text);
}

function modeLabel(doctor: Doctor): string {
  return doctor.booking_mode === "TOKEN" ? "token queue" : "appointment";
}

function doctorOffer(doctor: Doctor, english: boolean): string {
  if (english) {
    return `${doctor.full_name} is a ${doctor.specialization.toLowerCase()} at ${doctor.clinic_name}, ${doctor.address}. The consultation fee is ₹${doctor.consultation_fee} and it is a ${modeLabel(doctor)}. Shall I check the next slot?`;
  }
  return `${doctor.full_name} ${doctor.specialization.toLowerCase()} hain — ${doctor.clinic_name}, ${doctor.address}. Fee ₹${doctor.consultation_fee} hai aur yeh ${modeLabel(doctor)} hai. Agla slot dekh loon?`;
}

export interface ReceptionistReply {
  messages: string[];
  lang: Language;
  booking?: BookingConfirmation;
  emergency?: { text: string; dial: string };
}

export class MockReceptionist {
  private readonly patient: PatientLike;
  private stage: "new" | "awaiting_symptom" | "offered" | "booked" | "emergency" = "new";
  private pendingDoctor: Doctor | null = null;
  private pendingSummary = GENERAL_SUMMARY;

  constructor(patient: PatientLike) {
    this.patient = patient;
  }

  greeting(): { text: string; lang: Language } {
    this.stage = "awaiting_symptom";
    const name = firstName(this.patient.full_name);
    return {
      text: `Namaste ${name} ji, main Saathi hoon — aapki clinic receptionist. Aaj kya taqleef hai, ya kis doctor se milna hai?`,
      lang: "hi-en",
    };
  }

  respond(rawText: string): ReceptionistReply {
    const text = rawText.trim();
    if (!text) {
      return {
        messages: ["Kuch sunai nahi diya. Phir se bataiye — kis problem ke liye doctor chahiye?"],
        lang: "hi-en",
      };
    }

    if (this.stage === "emergency") {
      return {
        messages: [
          "Please abhi 108 par call kijiye ya nearest hospital ke emergency department jaiye. Main is situation mein appointment book nahi kar sakti.",
        ],
        lang: "hi-en",
      };
    }

    if (detectEmergency(text)) {
      this.stage = "emergency";
      return {
        messages: [
          "Yeh emergency lag rahi hai. Please abhi 108 par call kijiye ya sabse paas ke hospital ke emergency department jaiye.",
          "Main aapke liye appointment book nahi kar sakti — pehle medical help lein.",
        ],
        lang: detectLanguage(text) === "en" ? "en" : "hi-en",
        emergency: {
          text: "The symptoms you described may need urgent medical help.",
          dial: "108",
        },
      };
    }

    const lang = detectLanguage(text);
    const english = lang === "en";

    if (this.stage === "offered" && this.pendingDoctor) {
      if (affirmative(text)) return this.confirmBooking(text, english, lang);
      if (decline(text)) {
        this.pendingDoctor = null;
        this.stage = "awaiting_symptom";
        return {
          messages: english
            ? ["No problem. Tell me the symptom and I'll find another doctor nearby."]
            : ["Koi baat nahi. Symptom bataiye, main paas ka doosra doctor dhoondhti hoon."],
          lang,
        };
      }
      return {
        messages: english
          ? ["Just say yes or no — shall I book it?"]
          : ["Bas 'haan' ya 'nahi' bata dijiye — book kar doon?"],
        lang,
      };
    }

    if (this.stage === "booked") {
      if (/(thank|thanks|shukriya|dhanyavad)/i.test(text)) {
        return {
          messages: english
            ? ["You're welcome. Take care — Saathi is here if you need anything else."]
            : ["Aapka swagat hai. Apna khayal rakhiye — kuch aur chahiye toh bataiye."],
          lang,
        };
      }
      if (/(cancel|rebook|change|badalna)/i.test(text)) {
        return {
          messages: english
            ? ["For changes or cancellation, please call the clinic reception. I can book a fresh appointment if you like."]
            : ["Change ya cancel karne ke liye clinic reception par call kijiye. Naya appointment chahiye toh bataiye."],
          lang,
        };
      }
      this.stage = "awaiting_symptom";
    }

    const match = matchSpecialty(text);
    if (!match) {
      const hasDoctorWord = /(doctor|daktar|appointment|token|slot|milna)/i.test(text);
      if (hasDoctorWord) {
        this.stage = "awaiting_symptom";
        return {
          messages: [
            english
              ? "Sure. Which problem is this for — dental, skin, a child, or a general check-up?"
              : "Zaroor. Kis problem ke liye — dant, skin, bacche, ya general check-up?",
          ],
          lang,
        };
      }
      return {
        messages: [
          english
            ? "I can book a doctor, join a token queue, or check the clinic queue. Tell me the symptom — for example, tooth pain or skin rash."
            : "Main doctor appointment, token queue, ya clinic ka queue bata sakti hoon. Symptom bataiye — jaise dant ka dard ya skin rash.",
        ],
        lang,
      };
    }

    const doctor = findDoctor({
      specialization: match.specialization,
      city: this.patient.last_city,
    });
    if (!doctor) {
      return {
        messages: [
          english
            ? "No clinic is accepting bookings for that right now. Please try again a little later."
            : "Abhi uske liye koi clinic bookings nahi le rahi. Thodi der baad try kijiye.",
        ],
        lang,
      };
    }

    this.pendingDoctor = doctor;
    this.pendingSummary = match.summary;
    this.stage = "offered";

    return {
      messages: [doctorOffer(doctor, english)],
      lang,
    };
  }

  private confirmBooking(text: string, english: boolean, lang: Language): ReceptionistReply {
    const doctor = this.pendingDoctor;
    if (!doctor) {
      return {
        messages: ["Doctor select nahi hua. Symptom phir se bataiye."],
        lang,
      };
    }

    const { confirmation } = createMockBooking({
      patient: { id: "mock-patient", full_name: this.patient.full_name },
      doctor,
      symptoms: `${this.pendingSummary}: ${text}`.slice(0, 200),
      source: "ONLINE_TEXT",
    });

    this.stage = "booked";
    this.pendingDoctor = null;

    if (confirmation.booking_type === "TOKEN") {
      const wait = confirmation.estimated_wait_mins ?? 0;
      return {
        messages: [
          english
            ? `Done! Your token for today is #${confirmation.token_number} with ${doctor.full_name}. The wait is about ${wait} minutes — please show this number at the reception.`
            : `Ho gaya! Aaj ka aapka token #${confirmation.token_number} hai, ${doctor.full_name} ke paas. Lagbhag ${wait} minute ka wait hai — reception par yeh number dikhaiye.`,
        ],
        lang,
        booking: confirmation,
      };
    }

    return {
      messages: [
        english
          ? `Booked! Your appointment with ${doctor.full_name} is confirmed for ${formatBookingDate(confirmation.booking_date)} at ${formatSlotTime(confirmation.slot_time)}. The clinic address is in the card below.`
          : `Book ho gaya! ${doctor.full_name} ke saath ${formatBookingDate(confirmation.booking_date)} ko ${formatSlotTime(confirmation.slot_time)} ka appointment confirm hai. Clinic ka address neeche card mein hai.`,
      ],
      lang,
      booking: confirmation,
    };
  }
}

/** Kept for tests that want to exercise matching without a patient. */
export const RECEPTIONIST_SPECIALTIES = SPECIALTY_MATCHES.map((match) => match.specialization);
