import { CalendarDays, MapPin, Timer } from "lucide-react";

import { Pill } from "@/components/ui/Pill";
import type { BookingConfirmation } from "@/lib/types";
import { formatBookingDate, formatSlotTime, formatWait } from "@/lib/utils";

export interface BookingCardProps {
  booking: BookingConfirmation;
}

/** Confirmation card rendered inline the moment `booking_confirmed` arrives. */
export function BookingCard({ booking }: BookingCardProps): React.JSX.Element {
  const isToken = booking.booking_type === "TOKEN";
  const bookedByVoice = booking.source === "ONLINE_VOICE";

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={`Booking confirmed with ${booking.doctor_name}`}
      className="animate-rise mt-4 rounded-2xl border border-line bg-paper p-5 shadow-lift"
    >
      <div className="flex items-center justify-between gap-3">
        <Pill tone="live" dot>
          Confirmed
        </Pill>
        <span className="micro-text text-ink-muted">
          {isToken ? "Token queue" : "Appointment"}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold tracking-tight text-ink">{booking.doctor_name}</h3>
          <p className="mt-0.5 text-[13px] text-ink-secondary">{booking.clinic_name}</p>
        </div>
        <div className="text-right">
          <p className="micro-text text-ink-muted">{isToken ? "Your token" : "Your slot"}</p>
          <p className="mt-1 font-serif text-[38px] leading-none text-ink">
            {isToken
              ? `#${String(booking.token_number ?? "—").padStart(2, "0")}`
              : formatSlotTime(booking.slot_time)}
          </p>
          {isToken && booking.estimated_wait_mins !== null ? (
            <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-ink-muted">
              <Timer className="size-3" strokeWidth={1.6} aria-hidden="true" />
              about {formatWait(booking.estimated_wait_mins)} away
            </p>
          ) : null}
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <div>
          <dt className="micro-text text-ink-muted">Date</dt>
          <dd className="mt-1 flex items-center gap-1.5 text-[13px] text-ink">
            <CalendarDays className="size-3.5 text-ink-faint" strokeWidth={1.6} aria-hidden="true" />
            {formatBookingDate(booking.booking_date)}
          </dd>
        </div>
        <div>
          <dt className="micro-text text-ink-muted">{isToken ? "Queue" : "Mode"}</dt>
          <dd className="mt-1 text-[13px] text-ink">
            {isToken ? "Walk-in token" : "Scheduled appointment"}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="micro-text text-ink-muted">Clinic address</dt>
          <dd className="mt-1 flex items-start gap-1.5 text-[13px] leading-relaxed text-ink">
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-ink-faint" strokeWidth={1.6} aria-hidden="true" />
            {booking.address}
          </dd>
        </div>
      </dl>

      <p className="mt-4 rounded-lg bg-surface px-3 py-2 text-[11px] leading-relaxed text-ink-secondary">
        {isToken
          ? "Show this token number at the clinic reception. You can close this tab and come back to it later."
          : "Please arrive 10 minutes early and show this confirmation at the reception."}
        <span className="ml-1 text-ink-muted">{bookedByVoice ? "· Booked by voice" : "· Booked by text"}</span>
      </p>
    </section>
  );
}
