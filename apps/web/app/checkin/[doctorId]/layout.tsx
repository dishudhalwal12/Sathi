import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Walk-in check-in",
  description: "Join the clinic queue from your phone. No app or password needed.",
  robots: { index: false, follow: false },
};

export default function CheckinLayout({
  children,
}: Readonly<{ children: React.ReactNode }>): React.ReactNode {
  return children;
}
