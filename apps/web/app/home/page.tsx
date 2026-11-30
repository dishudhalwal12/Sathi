import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Mic,
  Plus,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Ticket,
} from "lucide-react";

import { BrandMark } from "@/components/brand/Logo";
import { Pill } from "@/components/ui/Pill";
import { buttonStyles } from "@/components/ui/buttonStyles";
import { cn } from "@/lib/utils";

/** The seeded TOKEN-mode clinic, used for the check-in demo link. */
const DEMO_CLINIC_ID = "11111111-1111-1111-1111-111111111101";

/** Demo panels are labelled so nobody mistakes a mock for a live clinic. */
export const metadata: Metadata = {
  title: "Saathi — the voice receptionist for Indian clinics",
  description:
    "Saathi answers the clinic phone in Hindi, English or Hinglish, books the appointment, hands out a token and keeps the queue honest.",
};

/* -------------------------------------------------------------------------- */
/*  Content                                                                   */
/* -------------------------------------------------------------------------- */

const ROLE_CARDS = [
  {
    index: "01",
    href: "/patient",
    icon: Mic,
    title: "I'm a patient",
    tagline: "Talk to Saathi",
    body: "Speak or type. Book a slot, move it, or just ask which token is running. Hindi, English, or the mix you actually speak.",
    cta: "Start talking",
  },
  {
    index: "02",
    href: "/doctor",
    icon: Stethoscope,
    title: "I'm a doctor",
    tagline: "Clinic workspace",
    body: "The queue in front of you, call-next, walk-ins from the QR poster, and today's list without three tabs open.",
    cta: "Open workspace",
  },
  {
    index: "03",
    href: "/token",
    icon: Ticket,
    title: "I've got a token",
    tagline: "Token desk",
    body: "See who is being seen, how many people are ahead of you, and roughly when your turn comes. It refreshes itself.",
    cta: "Check my token",
  },
] as const;

const STEPS = [
  {
    number: "1",
    title: "You talk",
    body: "“Kal subah 11 baje ka appointment chahiye.” That is the whole form. No menus, no keypad, no press-1-for-English.",
  },
  {
    number: "2",
    title: "Saathi checks the day",
    body: "Real slots and real timings. It confirms in the language you used and keeps the booking.",
  },
  {
    number: "3",
    title: "You turn up",
    body: "The token lives on your phone. The queue moves, and the number on the screen moves with it.",
  },
] as const;

const FEATURES = [
  {
    icon: Mic,
    title: "Bilingual, for real",
    body: "Hindi, English, or the Hinglish in between. The Devanagari text uses a self-hosted font, so it never falls back to whatever the phone happened to pick.",
  },
  {
    icon: Smartphone,
    title: "No app store detour",
    body: "It opens from a link and runs in the browser. A patient who wants it on the home screen adds it in one tap. A patient who doesn't loses nothing.",
  },
  {
    icon: CalendarDays,
    title: "A queue you can trust",
    body: "Now-serving and the wait estimate come from the same records the doctor is looking at. When it is wrong, it is wrong for everyone at once.",
  },
  {
    icon: ShieldCheck,
    title: "It runs without a database",
    body: "Demo mode keeps everything in the browser, so the whole thing can be clicked through before any clinic data goes near it.",
  },
] as const;

const FAQS = [
  {
    q: "Do patients have to install anything?",
    a: "No. It is a link. Adding it to the home screen is optional, and the page keeps working if they never do.",
  },
  {
    q: "Which languages does it understand?",
    a: "Hindi, English and Hinglish. It answers in whichever one the patient used, and the interface renders both scripts cleanly.",
  },
  {
    q: "What happens when the internet drops?",
    a: "The patient screen is cached, so it keeps opening. Anything typed stays in the tab. Confirming a new booking needs a connection for those few seconds.",
  },
  {
    q: "How does a clinic start using it?",
    a: "A doctor opens the clinic workspace, signs in with the demo clinic, and puts the check-in link or QR poster at reception. Walk-ins check themselves in.",
  },
  {
    q: "Where does patient data live?",
    a: "In demo mode, on the device in front of you. With a clinic database connected, in that database. This page is the reception, not the filing cabinet.",
  },
] as const;

const MARQUEE = [
  "Walk in",
  "Say your name",
  "Hear your token",
  "Take a seat",
  "No forms",
  "No switchboard",
  "हिंदी · English · Hinglish",
] as const;

const WAVE = [
  28, 46, 62, 38, 74, 52, 88, 66, 34, 58, 82, 48, 70, 92, 60, 40, 76, 54, 86, 44, 68, 36, 58, 80,
  50, 30,
] as const;

/* -------------------------------------------------------------------------- */
/*  Small building blocks                                                     */
/* -------------------------------------------------------------------------- */

function Eyebrow({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="micro-text text-ink-muted">{children}</p>;
}

function Marquee(): React.JSX.Element {
  const row = (
    <span className="flex shrink-0 items-center gap-6 pr-6">
      {MARQUEE.map((item) => (
        <span key={item} className="flex items-center gap-6">
          {item}
          <span aria-hidden="true" className="text-[10px] opacity-70">
            ✦
          </span>
        </span>
      ))}
    </span>
  );

  return (
    <div className="relative -mx-4 my-16 -rotate-[1.6deg] border-y border-ember-ink/20 bg-ember py-3.5 text-paper sm:-mx-8">
      <div className="flex w-max animate-marquee items-center text-[12px] font-semibold uppercase tracking-[0.22em]">
        {row}
        {row}
        {row}
        {row}
      </div>
    </div>
  );
}

function HeroArt(): React.JSX.Element {
  return (
    <div className="relative overflow-hidden rounded-[30px] border border-line bg-paper shadow-lift">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_85%_0%,var(--color-ember-soft)_0%,transparent_55%)]"
      />
      <span
        aria-hidden="true"
        className="devanagari pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 select-none text-[13rem] leading-none text-ember/[0.07]"
      >
        साथी
      </span>

      <div className="relative flex items-center justify-between gap-3 px-5 pt-5">
        <Pill tone="live" dot pulse>
          Saathi is listening
        </Pill>
        <span className="micro-text text-ink-faint">00:12</span>
      </div>

      <div className="relative flex h-44 items-end justify-center gap-[5px] px-6 pt-6">
        {WAVE.map((height, index) => (
          <span
            key={index}
            aria-hidden="true"
            className={cn(
              "w-[6px] shrink-0 rounded-full",
              index % 5 === 0 ? "bg-ember" : "bg-ink/25",
            )}
            style={{ height: `${height}%` }}
          />
        ))}
      </div>

      <div className="relative m-4 space-y-3 rounded-2xl border border-line bg-canvas/90 p-4">
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          <span className="font-medium text-ink">You ·</span> “Doctor se milna hai aaj. Subah ke
          baad.”
        </p>
        <p className="text-[13px] leading-relaxed text-ink-secondary">
          <span className="font-medium text-ember">Saathi ·</span> “Dr. Mehta ke paas 11:30 khaali
          hai. Aapka naam?”
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="micro-text rounded-full bg-ember-soft px-2.5 py-1 text-ember-ink">
            Booked · 11:30 AM
          </span>
          <span className="micro-text text-ink-faint">Demo clinic</span>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                      */
/* -------------------------------------------------------------------------- */

export default function LandingPage(): React.JSX.Element {
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Header ------------------------------------------------------------ */}
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur supports-[backdrop-filter]:bg-canvas/70">
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="hidden items-center gap-1.5 sm:flex">
            <Link
              href="/patient"
              className="rounded-full border border-line bg-paper px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
            >
              For patients
            </Link>
            <Link
              href="/doctor"
              className="rounded-full border border-line bg-paper px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
            >
              For clinics
            </Link>
          </div>

          <Link href="/" className="flex items-center gap-2.5" aria-label="Saathi home">
            <BrandMark />
            <span className="flex flex-col leading-none">
              <span className="text-[17px] font-semibold tracking-[-0.02em]">Saathi</span>
              <span className="devanagari mt-1 text-[11px] leading-none text-ink-muted">साथी</span>
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <Link
              href="/token"
              className="hidden rounded-full px-3 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink sm:inline-flex"
            >
              Token desk
            </Link>
            <Link href="/patient" className={buttonStyles({ size: "sm" })}>
              Open Saathi
              <ArrowRight className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero ----------------------------------------------------------- */}
        <section className="relative overflow-hidden">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 pb-10 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-14">
            <div className="relative">
              <div className="flex flex-wrap items-center gap-2">
                <Pill tone="outline" dot>
                  Speak, don&rsquo;t type
                </Pill>
                <Pill tone="outline">हिंदी · English · Hinglish</Pill>
              </div>

              <h1 className="mt-6 text-[clamp(2.6rem,7vw,4.7rem)] font-semibold uppercase leading-[0.9] tracking-[-0.045em]">
                <span className="block">Say it out loud.</span>
                <span className="block">We&rsquo;ll take it</span>
                <span className="block text-ember">from there.</span>
              </h1>

              <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-ink-secondary sm:text-base">
                Saathi answers the clinic phone, books the appointment and hands out the token —
                in Hindi, English, or whatever mix the patient turns up speaking. Your receptionist
                can stay with the person already sitting in front of them.
              </p>

              <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <Link href="/patient" className={buttonStyles({ size: "lg" })}>
                  <Mic className="size-4" strokeWidth={1.7} aria-hidden="true" />
                  Talk to Saathi
                </Link>
                <Link
                  href="/doctor"
                  className={buttonStyles({ variant: "outline", size: "lg" })}
                >
                  <Stethoscope className="size-4" strokeWidth={1.7} aria-hidden="true" />
                  I run a clinic
                </Link>
              </div>

              <p className="mt-4 text-[12px] text-ink-faint">
                Have a look around first. It is a demo clinic, and बात हिंदी में भी होती है.
              </p>
            </div>

            <HeroArt />
          </div>
        </section>

        <Marquee />

        {/* About ---------------------------------------------------------- */}
        <section className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
          <Eyebrow>A bit about Saathi</Eyebrow>
          <p className="mt-5 font-serif text-[clamp(1.5rem,3.6vw,2.6rem)] leading-[1.15] text-ember">
            A clinic queue usually starts with a phone nobody has time to answer. Saathi picks it
            up, takes the booking in the language the patient called in, and gives them a token
            number they can believe. No hold music. No callback that never comes.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Pill tone="neutral">Built for Indian clinics</Pill>
            <Pill tone="neutral">Works on the phone in your pocket</Pill>
            <Pill tone="neutral">A receptionist, not a chatbot</Pill>
          </div>
        </section>

        {/* Roles ---------------------------------------------------------- */}
        <section className="mx-auto max-w-6xl scroll-mt-24 px-4 py-20 sm:px-6" id="start">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <Eyebrow>Pick your door</Eyebrow>
              <h2 className="mt-4 text-[clamp(2rem,5vw,3.4rem)] font-semibold uppercase leading-[0.92] tracking-[-0.04em]">
                Who&rsquo;s asking?
              </h2>
            </div>
            <p className="max-w-sm text-[13px] leading-relaxed text-ink-muted">
              Everyone ends up looking at the same queue, just from a different chair. Pick yours
              and Saathi starts from there.
            </p>
          </div>

          <div className="mt-10 grid gap-3 md:grid-cols-3">
            {ROLE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.href}
                  href={card.href}
                  className="group relative flex flex-col rounded-[22px] border border-line bg-paper p-6 transition-all duration-200 hover:-translate-y-1 hover:border-line-strong hover:shadow-lift focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
                >
                  <div className="flex items-start justify-between">
                    <span className="micro-text text-ink-faint">{card.index}</span>
                    <span className="grid size-11 place-items-center rounded-full border border-line bg-canvas text-ink transition-colors group-hover:border-ember group-hover:bg-ember-soft group-hover:text-ember">
                      <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
                    </span>
                  </div>

                  <h3 className="mt-8 text-[19px] font-semibold tracking-[-0.01em]">
                    {card.title}
                  </h3>
                  <p className="micro-text mt-2 text-ember">{card.tagline}</p>
                  <p className="mt-3 flex-1 text-[13px] leading-relaxed text-ink-muted">
                    {card.body}
                  </p>

                  <span className="mt-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink">
                    {card.cta}
                    <ArrowUpRight
                      className="size-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* How it works --------------------------------------------------- */}
        <section className="border-y border-line bg-surface/60">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <Eyebrow>How it works</Eyebrow>
            <h2 className="mt-4 max-w-2xl text-[clamp(1.8rem,4.4vw,3rem)] font-semibold uppercase leading-[0.94] tracking-[-0.04em]">
              From hello to a token number.
            </h2>

            <ol className="mt-10 grid gap-px overflow-hidden rounded-[22px] border border-line bg-line md:grid-cols-3">
              {STEPS.map((step) => (
                <li key={step.number} className="bg-paper p-6 sm:p-8">
                  <span className="font-serif text-4xl leading-none text-ember">{step.number}</span>
                  <h3 className="mt-5 text-[16px] font-semibold">{step.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features ------------------------------------------------------- */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-[20px] border border-line bg-paper p-6"
                >
                  <span className="grid size-9 place-items-center rounded-full bg-ember-soft text-ember">
                    <Icon className="size-4" strokeWidth={1.7} aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-[15px] font-semibold">{feature.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{feature.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* FAQ ------------------------------------------------------------ */}
        <section className="mx-auto max-w-3xl px-4 pb-20 sm:px-6" id="faq">
          <Eyebrow>Frequently asked</Eyebrow>
          <h2 className="mt-4 text-[clamp(1.8rem,4.4vw,2.8rem)] font-semibold uppercase leading-[0.94] tracking-[-0.04em]">
            The questions we keep getting
          </h2>

          <div className="mt-8 border-t border-line">
            {FAQS.map((item) => (
              <details key={item.q} className="group border-b border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-[15px] font-medium tracking-[-0.01em] marker:content-none [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <Plus
                    className="size-4 shrink-0 text-ink-faint transition-transform duration-200 group-open:rotate-45"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </summary>
                <p className="pb-5 pr-10 text-[13px] leading-relaxed text-ink-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      {/* Footer ----------------------------------------------------------- */}
      <footer className="bg-ink text-paper">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <p className="micro-text text-paper/40">That&rsquo;s the tour</p>
          <h2 className="mt-4 text-[clamp(2.2rem,6vw,4.4rem)] font-semibold uppercase leading-[0.9] tracking-[-0.045em]">
            Come
            <br />
            say hello.
          </h2>
          <p className="devanagari mt-4 text-[15px] text-paper/50">
            चलिए, एक बार बात करके देखिए।
          </p>

          <div className="mt-8 flex flex-col gap-2.5 sm:flex-row">
            <Link
              href="/patient"
              className={buttonStyles({
                size: "lg",
                variant: "secondary",
                className: "bg-paper text-ink hover:bg-paper/90",
              })}
            >
              <Mic className="size-4" strokeWidth={1.7} aria-hidden="true" />
              Talk to Saathi
            </Link>
            <Link
              href="/doctor"
              className={buttonStyles({
                size: "lg",
                variant: "ghost",
                className: "border border-paper/20 text-paper hover:bg-paper/10 hover:text-paper",
              })}
            >
              <Stethoscope className="size-4" strokeWidth={1.7} aria-hidden="true" />
              Clinic workspace
            </Link>
          </div>

          <div className="mt-14 flex flex-col gap-6 border-t border-paper/15 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg border border-paper/20">
                <span className="devanagari text-[13px] leading-none">सा</span>
              </span>
              <span className="text-[13px] font-medium">Saathi</span>
              <span className="text-[11px] text-paper/40">bilingual voice receptionist</span>
            </div>

            <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-paper/60">
              <Link href="/patient" className="transition-colors hover:text-paper">
                Patient
              </Link>
              <Link href="/doctor" className="transition-colors hover:text-paper">
                Doctor
              </Link>
              <Link href="/token" className="transition-colors hover:text-paper">
                Token
              </Link>
              <Link href={`/checkin/${DEMO_CLINIC_ID}`} className="transition-colors hover:text-paper">
                Walk-in check-in
              </Link>
              <Link href="/#faq" className="transition-colors hover:text-paper">
                FAQ
              </Link>
            </nav>
          </div>

          <p className="mt-6 text-[11px] leading-relaxed text-paper/35">
            Made for Indian clinics · हिंदी, English and Hinglish · Demo build: patient data stays
            in your browser unless a clinic database is connected.
          </p>
        </div>
      </footer>
    </div>
  );
}
