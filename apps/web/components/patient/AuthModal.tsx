"use client";

import { useEffect, useId, useState } from "react";
import { ArrowRight, Check, Copy, LogOut, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Spinner } from "@/components/ui/Spinner";
import { isMockMode, loginPatient, signupPatient } from "@/lib/data";
import type { Patient } from "@/lib/types";
import {
  initials,
  isValidPhone,
  isValidUserCode,
  normalizePhone,
  normalizeUserCode,
} from "@/lib/utils";

type AuthTab = "returning" | "new";

const DEMO_CREDENTIALS = {
  full_name: "Rohit Sharma",
  phone: "9876543210",
  user_code: "SAATHI-4821",
};

const TABS = [
  { value: "returning" as const, label: "Returning patient" },
  { value: "new" as const, label: "New patient" },
];

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  patient: Patient | null;
  onAuthenticated: (patient: Patient, autoStartCall: boolean) => void;
  onStartCall: (patient: Patient) => void;
  onSignOut: () => void;
}

/**
 * Patient identity in a modal — never a login wall. Returning patients enter
 * name + mobile + SAATHI-XXXX; new patients get an ID generated on the spot.
 */
export function AuthModal({
  open,
  onClose,
  patient,
  onAuthenticated,
  onStartCall,
  onSignOut,
}: AuthModalProps): React.JSX.Element {
  const ids = {
    name: useId(),
    phone: useId(),
    code: useId(),
    consent: useId(),
  };

  const [tab, setTab] = useState<AuthTab>("returning");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<Patient | null>(null);
  const [copied, setCopied] = useState(false);
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    setShowDemo(isMockMode());
  }, []);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setCreated(null);
    setCopied(false);
    setTab("returning");
  }, [open]);

  const resetForm = (): void => {
    setName("");
    setPhone("");
    setCode("");
    setConsent(false);
    setFormError(null);
  };

  const handleTab = (next: AuthTab): void => {
    setTab(next);
    setFormError(null);
  };

  const validate = (): string | null => {
    if (name.trim().length < 2) return "Please enter your full name.";
    if (!isValidPhone(phone)) return "Enter a valid 10-digit Indian mobile number.";
    if (tab === "returning" && !isValidUserCode(code)) {
      return "Your SAATHI ID looks like SAATHI-4821 (four digits).";
    }
    if (tab === "new" && !consent) {
      return "Please agree to the 30-day transcript retention to continue.";
    }
    return null;
  };

  const handleLogin = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const response = await loginPatient({
        full_name: name.trim(),
        phone: normalizePhone(phone),
        user_code: normalizeUserCode(code),
      });
      onAuthenticated(response.patient, true);
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (tab !== "new") return;
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const newPatient = await signupPatient({
        full_name: name.trim(),
        phone: normalizePhone(phone),
      });
      setCreated(newPatient);
      onAuthenticated(newPatient, false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not create your ID. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async (): Promise<void> => {
    setBusy(true);
    setFormError(null);
    try {
      const response = await loginPatient(DEMO_CREDENTIALS);
      onAuthenticated(response.patient, true);
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "The demo patient is unavailable.");
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard can be blocked — the code is visible to type manually */
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={created ? "You're all set" : patient ? "Your Saathi account" : "Before we call"}
      description={
        created
          ? "Save this ID — it keeps your visits and prescriptions together."
          : patient
            ? "Signed in on this device. Switch accounts or sign out below."
            : "No password, no forms after this. Your mobile and ID keep your visits together."
      }
    >
      {created ? (
        <div className="animate-fade space-y-5">
          <div className="rounded-xl border border-line bg-surface p-4 text-center">
            <p className="micro-text text-ink-muted">Your SAATHI ID</p>
            <p className="mt-2 font-mono text-2xl font-medium tracking-[0.08em] text-ink">
              {created.user_code}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {created.full_name} · {created.phone}
            </p>
            <button
              type="button"
              onClick={() => void copyCode(created.user_code)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
            >
              {copied ? (
                <Check className="size-3" strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <Copy className="size-3" strokeWidth={1.6} aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy ID"}
            </button>
          </div>

          <Button
            size="lg"
            className="w-full"
            onClick={() => onStartCall(created)}
          >
            Start voice call
            <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
          </Button>
          <p className="text-center text-xs leading-relaxed text-ink-muted">
            Or close this and type your question below — Saathi replies in text and voice.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {patient ? (
            <div className="flex items-center gap-3 rounded-xl border border-line bg-surface/70 p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-pill text-xs font-medium text-ink">
                {initials(patient.full_name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{patient.full_name}</p>
                <p className="font-mono text-[11px] uppercase tracking-wide text-ink-muted">
                  {patient.user_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  resetForm();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-ink-secondary transition-colors hover:bg-paper hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                <LogOut className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                Sign out
              </button>
            </div>
          ) : null}

          <SegmentedControl options={TABS} value={tab} onChange={handleTab} label="Patient type" />

          <form onSubmit={tab === "new" ? handleSignup : handleLogin} className="space-y-4" noValidate>
            <Field label="Full name" htmlFor={ids.name}>
              <TextInput
                id={ids.name}
                name="name"
                autoComplete="name"
                placeholder="e.g. Rohit Sharma"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
                data-autofocus
              />
            </Field>

            <Field label="Mobile number" htmlFor={ids.phone}>
              <TextInput
                id={ids.phone}
                name="phone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="10-digit mobile number"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                disabled={busy}
                maxLength={13}
              />
            </Field>

            {tab === "returning" ? (
              <Field
                label="SAATHI ID"
                htmlFor={ids.code}
                hint="From your last visit, e.g. SAATHI-4821."
              >
                <TextInput
                  id={ids.code}
                  name="user_code"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="SAATHI-4821"
                  value={code}
                  onChange={(event) => setCode(event.target.value.toUpperCase())}
                  disabled={busy}
                  className="font-mono tracking-wide"
                  maxLength={11}
                />
              </Field>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor={ids.consent}
                  className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-surface/50 p-3"
                >
                  <input
                    id={ids.consent}
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                    disabled={busy}
                    className="mt-0.5 size-4 shrink-0 rounded border-line-strong accent-ink"
                  />
                  <span className="text-xs leading-relaxed text-ink-secondary">
                    I agree that Saathi may save this call&apos;s transcript for 30 days so the
                    clinic can follow up. I can ask for it to be deleted at any time.
                  </span>
                </label>
                {!consent && formError?.includes("agree") ? (
                  <p role="alert" className="text-xs text-alert">
                    {formError}
                  </p>
                ) : null}
              </div>
            )}

            {formError && !formError.includes("agree") ? (
              <p role="alert" className="rounded-lg bg-alert-soft px-3 py-2 text-xs leading-relaxed text-alert">
                {formError}
              </p>
            ) : null}

            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {tab === "new" ? "Create my SAATHI ID" : "Continue to call"}
              {!busy ? (
                <ArrowRight className="size-4" strokeWidth={1.6} aria-hidden="true" />
              ) : null}
            </Button>
          </form>

          {showDemo ? (
            <div className="border-t border-line pt-4">
              <button
                type="button"
                onClick={() => void handleDemo()}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink disabled:opacity-50"
              >
                {busy ? <Spinner /> : null}
                Try the demo patient — Rohit Sharma
              </button>
            </div>
          ) : null}

          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-muted">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            Transcripts are private to you and the clinic, and auto-delete after 30 days.
          </p>
        </div>
      )}
    </Modal>
  );
}
