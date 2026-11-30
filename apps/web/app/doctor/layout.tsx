import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Clinic workspace",
  description: "Saathi clinic workspace for doctors — live queue, appointments and patient calls.",
  robots: { index: false, follow: false },
};

export default function DoctorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactNode {
  return children;
}
