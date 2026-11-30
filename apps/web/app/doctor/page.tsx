"use client";

import { BrandMark, Wordmark } from "@/components/brand/Logo";
import { DoctorEntry } from "@/components/doctor/DoctorEntry";
import { DoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { Spinner } from "@/components/ui/Spinner";
import { useDoctorSession } from "@/hooks/useDoctorSession";

export default function DoctorPage(): React.JSX.Element {
  const { doctor, hydrated, setDoctor, signOut } = useDoctorSession();

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas">
        <div className="flex items-center gap-3">
          <BrandMark />
          <Wordmark />
          <Spinner />
        </div>
      </div>
    );
  }

  if (!doctor) {
    return <DoctorEntry onSignedIn={setDoctor} />;
  }

  return (
    <DoctorWorkspace
      doctor={doctor}
      onDoctorUpdated={setDoctor}
      onSignOut={() => {
        signOut();
      }}
    />
  );
}
