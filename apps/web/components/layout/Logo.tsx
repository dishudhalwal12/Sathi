"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/utils";

export interface LogoProps {
  className?: string;
  showWordmark?: boolean;
  size?: "sm" | "md";
}

/** Brand lock-up: the staged two-ring mark + Saathi wordmark. */
export function Logo({ className, showWordmark = true, size = "md" }: LogoProps): React.JSX.Element {
  const pathname = usePathname();
  const content = (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {/* Static brand asset from public/ — plain img keeps it dependency-free. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo.svg"
        alt=""
        aria-hidden="true"
        width={size === "md" ? 36 : 28}
        height={size === "md" ? 36 : 28}
        className={cn(
          "rounded-xl shadow-[0_8px_24px_-12px_rgba(109,93,252,0.9)]",
          size === "md" ? "size-9" : "size-7",
        )}
      />
      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "font-semibold tracking-tight text-ink",
              size === "md" ? "text-base" : "text-sm",
            )}
          >
            Saathi
          </span>
          <span className="mt-0.5 text-[0.68rem] font-medium tracking-[0.24em] text-saathi-300/80">
            साथी
          </span>
        </span>
      ) : null}
    </span>
  );

  return (
    <Link
      href="/"
      aria-label="Saathi home"
      className="rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0"
      aria-current={pathname === "/" ? "page" : undefined}
    >
      {content}
    </Link>
  );
}
