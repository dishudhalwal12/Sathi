import { AlertTriangle } from "lucide-react";

import { Pill } from "@/components/ui/Pill";
import type { BookingSource, BookingStatus } from "@/lib/types";

const STATUS_LABEL: Record<BookingStatus, string> = {
  CONFIRMED: "Waiting",
  IN_PROGRESS: "In chair",
  COMPLETED: "Done",
  CANCELLED: "Cancelled",
};

export function StatusPill({ status }: { status: BookingStatus }): React.JSX.Element {
  const tone =
    status === "IN_PROGRESS"
      ? "live"
      : status === "CONFIRMED"
        ? "wait"
        : status === "CANCELLED"
          ? "alert"
          : "neutral";
  return (
    <Pill tone={tone} dot={status === "IN_PROGRESS"} pulse={status === "IN_PROGRESS"}>
      {STATUS_LABEL[status]}
    </Pill>
  );
}

const SOURCE_LABEL: Record<BookingSource, string> = {
  ONLINE_VOICE: "Online voice",
  ONLINE_TEXT: "Online text",
  OFFLINE_QR: "Walk-in QR",
};

export function SourcePill({ source }: { source: BookingSource }): React.JSX.Element {
  return (
    <Pill tone={source === "OFFLINE_QR" ? "outline" : "info"}>{SOURCE_LABEL[source]}</Pill>
  );
}

export function EmergencyPill(): React.JSX.Element {
  return (
    <Pill tone="alert">
      <AlertTriangle className="size-3" strokeWidth={1.8} aria-hidden="true" />
      Emergency
    </Pill>
  );
}

export function ModePill({ mode }: { mode: "TOKEN" | "APPOINTMENT" }): React.JSX.Element {
  return (
    <Pill tone={mode === "TOKEN" ? "wait" : "info"}>
      {mode === "TOKEN" ? "Token queue" : "Appointments"}
    </Pill>
  );
}
