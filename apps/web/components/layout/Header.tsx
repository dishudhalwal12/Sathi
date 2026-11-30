"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, MessageCircle, Settings2 } from "lucide-react";

import { Logo } from "@/components/layout/Logo";
import { StatusChip } from "@/components/layout/StatusChip";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Home", labelHi: "होम", icon: Home },
  { href: "/chat", label: "Chat", labelHi: "बातचीत", icon: MessageCircle },
  { href: "/settings", label: "Settings", labelHi: "सेटिंग्स", icon: Settings2 },
] as const;

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Header(): React.JSX.Element {
  const pathname = usePathname();

  return (
    <header className="safe-top sticky top-0 z-40 border-b border-line/60 bg-surface-0/75 backdrop-blur-xl">
      <div className="mx-auto flex h-[4.25rem] w-full max-w-5xl items-center justify-between gap-3 px-4">
        <Logo />

        <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={`${item.label} (${item.labelHi})`}
                className={cn(
                  "inline-flex items-center gap-2 rounded-2xl px-3.5 py-2 text-sm font-medium transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0",
                  active
                    ? "bg-saathi-500/15 text-saathi-200 light:text-saathi-700"
                    : "text-ink-muted hover:bg-surface-2 hover:text-ink",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <StatusChip />
      </div>
    </header>
  );
}
