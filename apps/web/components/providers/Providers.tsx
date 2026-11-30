"use client";

import type { ReactNode } from "react";

import { PreferencesProvider } from "@/hooks/useSettings";
import { ThemeProvider } from "@/hooks/useTheme";

/** Client-side context providers mounted once by the root layout. */
export function Providers({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <ThemeProvider>
      <PreferencesProvider>{children}</PreferencesProvider>
    </ThemeProvider>
  );
}
