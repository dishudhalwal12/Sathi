"use client";

import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const CONTROL =
  "w-full rounded-xl border border-line bg-paper px-3.5 text-sm text-ink placeholder:text-ink-muted " +
  "transition-colors focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/10 " +
  "disabled:cursor-not-allowed disabled:bg-surface disabled:text-ink-muted";

export interface FieldProps {
  label: string;
  htmlFor: string;
  error?: string | null;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, error, hint, children, className }: FieldProps): React.JSX.Element {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink-secondary">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs leading-relaxed text-alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-xs leading-relaxed text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export function TextInput({ className, error, ...props }: TextInputProps): React.JSX.Element {
  return (
    <input
      className={cn(CONTROL, "h-11", error && "border-alert focus:border-alert focus:ring-alert/10", className)}
      aria-invalid={error || undefined}
      {...props}
    />
  );
}

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export function TextArea({ className, error, ...props }: TextAreaProps): React.JSX.Element {
  return (
    <textarea
      className={cn(CONTROL, "min-h-24 resize-none py-2.5", error && "border-alert", className)}
      aria-invalid={error || undefined}
      {...props}
    />
  );
}
