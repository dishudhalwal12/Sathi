"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const BASE =
  "relative inline-flex select-none items-center justify-center gap-2 rounded-2xl font-medium tracking-tight transition-all duration-200 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saathi-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 " +
  "disabled:pointer-events-none disabled:opacity-50 active:translate-y-px";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-gradient-to-br from-saathi-500 to-saathi-700 text-white shadow-[0_10px_30px_-12px_rgba(109,93,252,0.9)] " +
    "hover:from-saathi-400 hover:to-saathi-600 hover:shadow-[0_14px_36px_-12px_rgba(109,93,252,1)]",
  secondary:
    "border border-line-strong bg-surface-2 text-ink shadow-sm hover:border-saathi-500/60 hover:bg-surface-3",
  outline:
    "border border-saathi-500/40 bg-transparent text-saathi-200 hover:border-saathi-400 hover:bg-saathi-500/10 light:text-saathi-700",
  ghost: "text-ink-muted hover:bg-surface-2 hover:text-ink",
  danger:
    "border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:border-rose-400 hover:bg-rose-500/20 light:text-rose-600",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-9 px-3.5 text-sm",
  md: "h-11 px-5 text-sm",
  lg: "h-[3.25rem] px-7 text-base",
  icon: "size-11 rounded-2xl p-0",
};

export function buttonStyles(options: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  const { variant = "primary", size = "md", className } = options;
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", loading = false, disabled, children, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? "button"}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonStyles({ variant, size, className })}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});
