import Link from "next/link";
import { Compass } from "lucide-react";

import { BrandMark } from "@/components/brand/Logo";
import { buttonStyles } from "@/components/ui/buttonStyles";

export default function NotFound(): React.JSX.Element {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center px-6 py-12 text-center">
      <BrandMark className="size-12 rounded-2xl" />

      <p className="micro-text mt-6 text-ink-muted">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink">
        This page doesn&apos;t exist
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        The link may have moved. Saathi is still at the voice reception.
      </p>

      <Link href="/" className={buttonStyles({ size: "lg", className: "mt-8 w-full" })}>
        <Compass className="size-4" strokeWidth={1.6} aria-hidden="true" />
        Go to Saathi
      </Link>
    </div>
  );
}
