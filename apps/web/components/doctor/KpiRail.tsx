import { Card } from "@/components/ui/Card";
import type { DoctorDashboard } from "@/lib/types";
import { formatSlotTime, formatWait } from "@/lib/utils";

function Metric({
  label,
  value,
  sub,
  className,
}: {
  label: string;
  value: string;
  sub: string;
  className?: string;
}): React.JSX.Element {
  return (
    <div className={`rounded-xl border border-line bg-surface/70 p-4 ${className ?? ""}`}>
      <p className="micro-text text-ink-muted">{label}</p>
      <p className="mt-2 font-serif text-[32px] leading-none text-ink">{value}</p>
      <p className="mt-2 text-[11px] leading-tight text-ink-muted">{sub}</p>
    </div>
  );
}

export interface KpiRailProps {
  data: DoctorDashboard;
}

/** Right metric rail: Newsreader numerals, mono labels, muted status accents. */
export function KpiRail({ data }: KpiRailProps): React.JSX.Element {
  const { doctor, kpis, now_serving } = data;
  const tokenMode = doctor.booking_mode === "TOKEN";
  const serving = tokenMode
    ? kpis.currently_serving_token > 0
      ? `#${String(kpis.currently_serving_token).padStart(2, "0")}`
      : "—"
    : now_serving?.booking.slot_time
      ? formatSlotTime(now_serving.booking.slot_time)
      : "—";
  const wait = tokenMode
    ? kpis.estimated_wait_mins > 0
      ? `~${formatWait(kpis.estimated_wait_mins)}`
      : "No wait"
    : "On time";

  return (
    <aside aria-label="Today's clinic metrics" className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="micro-text text-ink-muted">Today at a glance</p>
        <span className="micro-text text-ink-faint">Live</span>
      </div>

      <Card className="grid grid-cols-2 gap-3 border-0 bg-transparent p-0 shadow-none xl:grid-cols-1">
        <Metric
          label="Total visits"
          value={String(kpis.total_visits)}
          sub={`${kpis.completed_count} completed · ${kpis.cancelled_count} cancelled`}
        />
        <Metric
          label={tokenMode ? "Now serving" : "In chair"}
          value={serving}
          sub={
            now_serving
              ? `${now_serving.patient.full_name}${tokenMode ? ` · token #${now_serving.booking.token_number}` : ""}`
              : "No one in the chair"
          }
        />
        <Metric
          label="Estimated wait"
          value={wait}
          sub={tokenMode ? `${kpis.estimated_wait_mins} min at ~${doctor.avg_consult_minutes} min/consult` : "Appointment slots on schedule"}
        />
        <Metric
          label="Online / walk-in"
          value={`${kpis.online_count} / ${kpis.walkin_count}`}
          sub="Voice, text and QR check-ins today"
        />
      </Card>
    </aside>
  );
}
