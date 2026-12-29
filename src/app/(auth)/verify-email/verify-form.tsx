"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import { CheckCircle2, MailCheck, RefreshCw } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, DevCodeNotice, FormError, type DevDeliveryInfo } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { verifyEmailSchema } from "@/lib/validation/schemas";

export function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();

  const tokenParam = searchParams.get("token") ?? "";
  const emailParam = searchParams.get("email") ?? "";
  const codeParam = searchParams.get("code") ?? "";

  const [email, setEmail] = useState(emailParam);
  const [code, setCode] = useState(codeParam.replace(/\D/g, "").slice(0, 6));
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [verified, setVerified] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [resendInfo, setResendInfo] = useState<string | null>(null);
  const [dev, setDev] = useState<DevDeliveryInfo | null>(null);

  const tokenAttemptedRef = useRef<string | null>(null);

  // Best-effort: find out whether someone is signed in (unverified) and prefill their email.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ user: { email: string; emailVerified: boolean } }>("/api/auth/me")
      .then((res) => {
        if (cancelled) return;
        setSignedInEmail(res.user.email);
        setEmail((cur) => cur || res.user.email);
        if (res.user.emailVerified) {
          setVerified(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Countdown for resend cooldown.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const verify = useCallback(
    async (input: { token?: string; code?: string; email?: string }) => {
      setSubmitting(true);
      setError(null);
      setFieldErrors({});
      try {
        const payload: { token?: string; code?: string; email?: string } = { ...input };
        if (!payload.email) delete payload.email;
        if (!payload.code) delete payload.code;
        if (!payload.token) delete payload.token;
        const parsed = verifyEmailSchema.safeParse(payload);
        if (!parsed.success) {
          setFieldErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
          setError("Please fix the highlighted fields.");
          return;
        }
        await apiFetch("/api/auth/verify-email", { method: "POST", body: parsed.data });
        setVerified(true);
        void globalMutate((k) => typeof k === "string" && k.startsWith("/api/auth/me"));
        void globalMutate((k) => typeof k === "string" && k.startsWith("/api/v1/"), undefined, { revalidate: true });
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.fieldErrors) setFieldErrors(err.fieldErrors);
          setError(err.message || "Verification failed. Try again.");
        } else {
          setError("Something went wrong. Check your connection and try again.");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [globalMutate],
  );

  // A link click carries ?token=… — verify it automatically (once per token).
  useEffect(() => {
    if (!tokenParam || tokenAttemptedRef.current === tokenParam) return;
    tokenAttemptedRef.current = tokenParam;
    void verify({ token: tokenParam });
  }, [tokenParam, verify]);

  // The server-issued dev code can be prefilled; the user still presses the button.
  useEffect(() => {
    if (codeParam) setCode(codeParam.replace(/\D/g, "").slice(0, 6));
  }, [codeParam]);

  const onCodeChange = (raw: string) => {
    setCode(raw.replace(/\D/g, "").slice(0, 6));
  };

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});
    void verify({ code, email: email.trim() || undefined });
  }

  async function resend() {
    if (resending || cooldown > 0) return;
    setResending(true);
    setError(null);
    setResendInfo(null);
    setDev(null);
    try {
      const res = await apiFetch<{ ok: true; alreadyVerified?: boolean; emailSent?: boolean; dev?: DevDeliveryInfo }>(
        "/api/auth/resend-verification",
        { method: "POST", body: email.trim() ? { email: email.trim() } : {} },
      );
      if (res.alreadyVerified) {
        setVerified(true);
        return;
      }
      if (res.dev?.code) {
        setDev(res.dev);
        setResendInfo("A new code was generated below.");
        setCode(res.dev.code);
      } else if (res.emailSent) {
        setResendInfo("If that address belongs to an unverified account, a new code is on its way.");
      } else {
        setResendInfo("If that address belongs to an unverified account, a new code is on its way.");
      }
      setCooldown(30);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.retryAfterSeconds) setCooldown(err.retryAfterSeconds);
        setError(err.message || "Couldn't resend the code. Try again.");
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setResending(false);
    }
  }

  if (verified) {
    return (
      <AuthShell
        title="Email verified"
        subtitle="Your address is confirmed and every part of Gesto is unlocked."
        footer={
          <>
            Wrong account?{" "}
            <Link href="/auth/login" className="font-medium no-underline hover:underline">
              Sign in with another
            </Link>
          </>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald/30 bg-emerald/10 text-emerald">
            <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          </span>
          <p className="mt-4 text-sm leading-relaxed text-fg-muted">
            Thanks{email ? `, ${email}` : ""}. You can head straight to your dashboard.
          </p>
          <Button className="mt-5 w-full" size="lg" onClick={() => router.replace("/app/dashboard")}>
            Continue to Gesto
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Check your inbox"
      subtitle={
        <>
          We sent a 6-digit verification code
          {email ? (
            <>
              {" "}
              to <span className="font-medium text-text">{email}</span>
            </>
          ) : null}
          . Enter it below to unlock your planner. The code expires in 30 minutes.
        </>
      }
      footer={
        <>
          Need a different account?{" "}
          <Link href="/auth/login" className="font-medium no-underline hover:underline">
            Back to sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <FormError message={error} /> : null}
        {resendInfo ? (
          <div role="status" className="rounded-xl border border-sky/30 bg-sky/10 px-3 py-2.5 text-sm text-sky">
            {resendInfo}
          </div>
        ) : null}
        <DevCodeNotice dev={dev} purpose="verify" email={email} />

        {!emailParam && !signedInEmail && !tokenParam ? (
          <Field label="Email address" htmlFor="verify-email" error={fieldErrors.email}>
            <Input
              id="verify-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              maxLength={254}
              error={Boolean(fieldErrors.email)}
            />
          </Field>
        ) : null}

        {!tokenParam ? (
          <Field label="6-digit code" htmlFor="verify-code" error={fieldErrors.code}>
            <Input
              id="verify-code"
              name="code"
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              placeholder="123456"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              error={Boolean(fieldErrors.code)}
              className="text-center font-mono text-2xl tracking-[0.45em] placeholder:tracking-[0.3em]"
            />
          </Field>
        ) : null}

        {tokenParam && submitting ? (
          <p className="text-center text-sm text-fg-muted">Verifying your link…</p>
        ) : null}

        {!tokenParam ? (
          <Button type="submit" className="w-full" size="lg" disabled={submitting || code.length !== 6}>
            <MailCheck className="mr-2 h-4 w-4" aria-hidden="true" />
            {submitting ? "Verifying…" : "Verify email"}
          </Button>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-xs text-fg-muted">
          <span>Didn&apos;t get the code?</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => void resend()} disabled={resending || cooldown > 0}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} aria-hidden="true" />
            {resending ? "Sending…" : cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
