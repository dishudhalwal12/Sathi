"use client";

import { useCallback, useState } from "react";
import { AlertCircle } from "lucide-react";

import { AppointmentsView } from "@/components/doctor/AppointmentsView";
import { DoctorMobileNav, DoctorSidebar, type DoctorTab } from "@/components/doctor/DoctorSidebar";
import { DoctorMobileHeader, DoctorTopbar } from "@/components/doctor/DoctorTopbar";
import { KpiRail } from "@/components/doctor/KpiRail";
import { LiveQueue } from "@/components/doctor/LiveQueue";
import { PatientsView } from "@/components/doctor/PatientsView";
import { QrView } from "@/components/doctor/QrView";
import { SettingsView } from "@/components/doctor/SettingsView";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Spinner } from "@/components/ui/Spinner";
import { useDoctorDashboard } from "@/hooks/useDoctorDashboard";
import type { AvailabilityPatch, Doctor } from "@/lib/types";

export interface DoctorWorkspaceProps {
  doctor: Doctor;
  onDoctorUpdated: (doctor: Doctor) => void;
  onSignOut: () => void;
}

export function DoctorWorkspace({
  doctor,
  onDoctorUpdated,
  onSignOut,
}: DoctorWorkspaceProps): React.JSX.Element {
  const dashboard = useDoctorDashboard(doctor.id);
  const [activeTab, setActiveTab] = useState<DoctorTab>("queue");

  const currentDoctor = dashboard.data?.doctor ?? doctor;

  const handleCallNext = useCallback((): void => {
    void dashboard.callNext().then((next) => {
      if (next) onDoctorUpdated(next.doctor);
    });
  }, [dashboard, onDoctorUpdated]);

  const handleToggleAvailability = useCallback((): void => {
    void dashboard
      .saveAvailability({ is_accepting_bookings: !currentDoctor.is_accepting_bookings })
      .then((updated) => {
        if (updated) onDoctorUpdated(updated);
      });
  }, [currentDoctor.is_accepting_bookings, dashboard, onDoctorUpdated]);

  const handleSaveSettings = useCallback(
    (patch: AvailabilityPatch): Promise<Doctor | null> =>
      dashboard.saveAvailability(patch).then((updated) => {
        if (updated) onDoctorUpdated(updated);
        return updated;
      }),
    [dashboard, onDoctorUpdated],
  );

  const queueCount = dashboard.data?.kpis.total_visits ?? 0;

  return (
    <div className="min-h-dvh bg-canvas">
      <DoctorSidebar
        doctor={currentDoctor}
        active={activeTab}
        queueCount={queueCount}
        onChange={setActiveTab}
        onSignOut={onSignOut}
      />

      <DoctorMobileHeader onSignOut={onSignOut} />

      <div className="lg:pl-[220px]">
        <DoctorTopbar
          doctor={currentDoctor}
          busy={dashboard.busy}
          refreshing={dashboard.refreshing}
          onToggleAvailability={handleToggleAvailability}
          onRefresh={() => void dashboard.refresh()}
          onSignOut={onSignOut}
        />
        <DoctorMobileNav active={activeTab} onChange={setActiveTab} />

        <main className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-4 sm:px-6">
          {dashboard.error && dashboard.data ? (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-alert-soft px-4 py-3 text-sm text-alert">
              <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
              <p>{dashboard.error}</p>
            </div>
          ) : null}

          {dashboard.loading && !dashboard.data ? (
            <Card className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-ink-muted">
              <Spinner />
              Loading today&apos;s clinic…
            </Card>
          ) : !dashboard.data ? (
            <Card className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-ink">Could not load this clinic</p>
              <p className="mt-1 text-[12px] text-ink-muted">
                {dashboard.error ?? "The dashboard is unavailable."}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <Button variant="outline" onClick={() => void dashboard.refresh()}>
                  Try again
                </Button>
                <Button variant="ghost" onClick={onSignOut}>
                  Back to clinic picker
                </Button>
              </div>
            </Card>
          ) : (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px] xl:items-start">
              <div className="min-w-0">
                {activeTab === "queue" ? (
                  <LiveQueue
                    data={dashboard.data}
                    busy={dashboard.busy}
                    onCallNext={handleCallNext}
                  />
                ) : null}
                {activeTab === "appointments" ? (
                  <AppointmentsView
                    doctor={currentDoctor}
                    onOpenQueue={() => setActiveTab("queue")}
                  />
                ) : null}
                {activeTab === "patients" ? (
                  <PatientsView
                    doctor={currentDoctor}
                    onOpenSettings={() => setActiveTab("settings")}
                  />
                ) : null}
                {activeTab === "qr" ? <QrView doctor={currentDoctor} /> : null}
                {activeTab === "settings" ? (
                  <SettingsView
                    doctor={currentDoctor}
                    busy={dashboard.busy}
                    onSave={handleSaveSettings}
                  />
                ) : null}
              </div>
              <KpiRail data={dashboard.data} />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
