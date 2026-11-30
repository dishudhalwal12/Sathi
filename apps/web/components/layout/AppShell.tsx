import type { ReactNode } from "react";

import { BottomNav } from "@/components/layout/BottomNav";
import { Header } from "@/components/layout/Header";
import { OfflineBanner } from "@/components/layout/OfflineBanner";

function BackgroundFX(): React.JSX.Element {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-surface-0" />
      <div className="absolute -top-40 left-1/2 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(109,93,252,0.22),transparent_65%)] blur-2xl" />
      <div className="absolute -left-32 top-1/3 h-80 w-80 rounded-full bg-[radial-gradient(circle,rgba(69,52,196,0.2),transparent_70%)] blur-2xl" />
      <div className="absolute -right-28 bottom-10 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(139,123,255,0.14),transparent_70%)] blur-2xl" />
      <div className="grid-hairline absolute inset-0 opacity-[0.35] [mask-image:radial-gradient(60%_50%_at_50%_0%,black,transparent)]" />
    </div>
  );
}

export interface AppShellProps {
  children: ReactNode;
}

/** Page chrome: aurora background, sticky header, content, safe-area bottom nav. */
export function AppShell({ children }: AppShellProps): React.JSX.Element {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <BackgroundFX />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-saathi-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>

      <Header />
      <OfflineBanner />

      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-6 md:pb-14">
        {children}
      </main>

      <footer className="mx-auto w-full max-w-5xl px-4 pb-28 text-center text-xs text-ink-subtle md:pb-8">
        <p>Saathi · साथी — a companion that listens · works offline once installed</p>
      </footer>

      <BottomNav />
    </div>
  );
}
