"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { logoMark as LogoMark } from "@/components/ui/logo";
import { cn } from "@/lib/client/cn";

export interface DevDeliveryInfo {
  code?: string;
  link?: string;
}

/** Shared frame for the signed-out account screens. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  wide = false,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="relative flex min-h-screen flex-1 items-center justify-center overflow-hidden bg-obsidian px-4 py-10 text-text">
      {/* Ambient emerald field */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-emerald/[0.10] blur-[120px]" />
        <div className="absolute -bottom-52 -left-24 h-[420px] w-[420px] rounded-full bg-[#38BDF8]/[0.06] blur-[110px]" />
        <div className="absolute -bottom-40 -right-24 h-[420px] w-[420px] rounded-full bg-emerald/[0.08] blur-[110px]" />
        <div
          className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(140,255,176,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(140,255,176,0.05) 1px, transparent 1px)",
            backgroundSize: "56px 56px",
            maskImage: "radial-gradient(ellipse 70% 60% at 50% 40%, black 20%, transparent 75%)",
            WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 40%, black 20%, transparent 75%)",
          }}
        />
      </div>

      <div className={cn("relative w-full", wide ? "max-w-[480px]" : "max-w-[430px]")}>
        <Link
          href="/"
          className="mb-7 flex items-center justify-center gap-2.5 no-underline outline-none focus-visible:ring-2 focus-visible:ring-emerald focus-visible:ring-offset-4 focus-visible:ring-offset-obsidian rounded-lg"
          aria-label="Gesto home"
        >
          <LogoMark className="h-9 w-9 rounded-[10px] shadow-[0_0_28px_-6px_var(--color-glow)]" />
          <span className="font-manrope text-2xl font-bold tracking-tight text-text">Gesto</span>
        </Link>

        <div className="glass-elevated relative rounded-2xl p-6 shadow-[var(--color-shadow)] sm:p-8">
          <div aria-hidden="true" className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-emerald/60 to-transparent" />
          <h1 className="font-manrope text-2xl font-bold tracking-tight text-text">{title}</h1>
          {subtitle ? <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{subtitle}</p> : null}
          <div className="mt-6">{children}</div>
        </div>

        {footer ? <div className="mt-5 text-center text-sm text-fg-muted">{footer}</div> : null}

        <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-fg-subtle">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Plan with purpose. Move with intent. No AI, no ads, no tracking.
        </p>
      </div>
    </div>
  );
}

/** Inline form-level message banner. */
export function AuthAlert({
  tone = "error",
  children,
  className,
}: {
  tone?: "error" | "success" | "info";
  children: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "info" ? Info : AlertCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm leading-relaxed",
        tone === "error" && "border-rose/30 bg-rose/10 text-rose",
        tone === "success" && "border-emerald/30 bg-emerald/10 text-emerald",
        tone === "info" && "border-sky/30 bg-sky/10 text-sky",
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Shown only when the server is running the development "console" email
 * transport. It surfaces the one-time code that would otherwise have been
 * emailed, so local development and tests can complete verification.
 */
export function DevCodeNotice({
  dev,
  purpose,
  email,
}: {
  dev: DevDeliveryInfo | null;
  purpose: "verify" | "reset";
  email?: string;
}) {
  if (!dev?.code) return null;
  const href =
    purpose === "reset"
      ? `/auth/reset-password?email=${encodeURIComponent(email ?? "")}&code=${encodeURIComponent(dev.code)}`
      : `/auth/verify-email?email=${encodeURIComponent(email ?? "")}&code=${encodeURIComponent(dev.code)}`;
  return (
    <div className="rounded-xl border border-dashed border-amber/40 bg-amber/[0.07] px-3.5 py-3 text-xs leading-relaxed text-amber">
      <p className="font-semibold uppercase tracking-wider">Development email transport</p>
      <p className="mt-1 text-secondary">
        No real email was sent. Your one-time code is{" "}
        <span className="rounded-md bg-elevated px-1.5 py-0.5 font-mono text-sm font-semibold tracking-[0.2em] text-text" data-testid="dev-code">
          {dev.code}
        </span>
      </p>
      <Link href={href} className="mt-2 inline-flex font-medium text-emerald no-underline hover:underline">
        Continue with this code →
      </Link>
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return <AuthAlert tone="error">{message}</AuthAlert>;
}

export function passwordStrengthHint() {
  return "At least 10 characters, including a letter and a number.";
}
