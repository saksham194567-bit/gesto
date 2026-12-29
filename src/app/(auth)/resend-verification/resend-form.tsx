"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Send } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, DevCodeNotice, FormError, type DevDeliveryInfo } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { resendVerificationSchema } from "@/lib/validation/schemas";

export function ResendVerificationForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") ?? "");
  const [signedIn, setSignedIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [alreadyVerified, setAlreadyVerified] = useState(false);
  const [dev, setDev] = useState<DevDeliveryInfo | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ user: { email: string; emailVerified: boolean } }>("/api/auth/me")
      .then((res) => {
        if (cancelled) return;
        setSignedIn(true);
        setEmail((cur) => cur || res.user.email);
        if (res.user.emailVerified) setAlreadyVerified(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});
    setDev(null);

    const trimmed = email.trim();
    const parsed = resendVerificationSchema.safeParse(trimmed ? { email: trimmed } : {});
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    if (!trimmed && !signedIn) {
      setFieldErrors({ email: "Enter the email address you signed up with" });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: true; alreadyVerified?: boolean; emailSent?: boolean; dev?: DevDeliveryInfo }>(
        "/api/auth/resend-verification",
        { method: "POST", body: trimmed ? { email: trimmed } : {} },
      );
      if (res.alreadyVerified) {
        setAlreadyVerified(true);
        return;
      }
      setSent(true);
      setDev(res.dev ?? null);
      setCooldown(30);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
        if (err.retryAfterSeconds) setCooldown(err.retryAfterSeconds);
        setError(err.message || "Couldn't send a new code. Try again.");
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (alreadyVerified) {
    return (
      <AuthShell title="Already verified" subtitle="This email address is confirmed — nothing more to do.">
        <div className="flex flex-col gap-2">
          <Button className="w-full" onClick={() => router.push("/app/dashboard")}>
            Go to dashboard
          </Button>
          <Link href="/auth/login" className="text-center text-sm no-underline hover:underline">
            Sign in with a different account
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Resend verification code"
      subtitle="We'll send a fresh 6-digit code to your email address. Previous codes stop working."
      footer={
        <>
          Already have a code?{" "}
          <Link
            href={email ? `/auth/verify-email?email=${encodeURIComponent(email)}` : "/auth/verify-email"}
            className="font-medium no-underline hover:underline"
          >
            Enter it here
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <FormError message={error} /> : null}
        {sent ? (
          <div role="status" className="rounded-xl border border-emerald/30 bg-emerald/10 px-3 py-2.5 text-sm leading-relaxed text-emerald">
            {dev?.code
              ? "A new code was generated. Use the development code below, or open the verification page."
              : "If that address belongs to an unverified account, a new code is on its way. Check your spam folder if it doesn't arrive within a minute."}
          </div>
        ) : null}
        <DevCodeNotice dev={dev} purpose="verify" email={email} />

        <Field label="Email address" htmlFor="resend-email" error={fieldErrors.email}>
          <Input
            id="resend-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            maxLength={254}
            error={Boolean(fieldErrors.email)}
            autoFocus={!email}
          />
        </Field>

        <Button type="submit" className="w-full" size="lg" disabled={submitting || cooldown > 0}>
          <Send className="mr-2 h-4 w-4" aria-hidden="true" />
          {submitting ? "Sending…" : cooldown > 0 ? `Resend available in ${cooldown}s` : "Send a new code"}
        </Button>
      </form>
    </AuthShell>
  );
}
