"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, MessageCircle, Settings2 } from "lucide-react";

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

/** Mobile-first tab bar with safe-area padding and a glowing active pill. */
export function BottomNav(): React.JSX.Element {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-3 gap-1 rounded-[1.6rem] border border-line bg-surface-1/85 p-1.5 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.95)] backdrop-blur-2xl">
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
                "group relative flex flex-col items-center justify-center gap-1 rounded-[1.15rem] py-2.5 text-[0.7rem] font-medium transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400",
                active ? "text-white" : "text-ink-muted hover:text-ink",
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[1.15rem] bg-gradient-to-br from-saathi-500 to-saathi-700 shadow-[0_8px_24px_-10px_rgba(109,93,252,0.95)]"
                />
              ) : null}
              <Icon
                className={cn("relative size-5 transition-transform group-active:scale-90")}
                strokeWidth={active ? 2.4 : 1.9}
                aria-hidden="true"
              />
              <span className="relative">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
