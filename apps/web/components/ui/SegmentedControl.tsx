"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
  icon?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
  size?: "sm" | "md";
}

/** Accessible segmented radio control with a sliding violet highlight. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  size = "md",
}: SegmentedControlProps<T>): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "grid gap-1 rounded-2xl border border-line bg-surface-2/70 p-1",
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-xl font-medium transition-all duration-200",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-1 focus-visible:ring-offset-surface-2",
              size === "md" ? "px-3 py-2.5 text-sm" : "px-2.5 py-2 text-xs",
              active
                ? "bg-gradient-to-br from-saathi-500 to-saathi-700 text-white shadow-[0_10px_24px_-14px_rgba(109,93,252,0.95)]"
                : "text-ink-muted hover:bg-surface-3 hover:text-ink",
            )}
          >
            {option.icon ? <span aria-hidden="true">{option.icon}</span> : null}
            <span className="flex flex-col items-center leading-tight">
              <span>{option.label}</span>
              {option.sublabel ? (
                <span
                  className={cn(
                    "text-[0.65rem] font-normal",
                    active ? "text-white/70" : "text-ink-subtle",
                  )}
                >
                  {option.sublabel}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
