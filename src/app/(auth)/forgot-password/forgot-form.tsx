"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Mail } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, DevCodeNotice, FormError, type DevDeliveryInfo } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { forgotPasswordSchema } from "@/lib/validation/schemas";

export function ForgotPasswordForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [dev, setDev] = useState<DevDeliveryInfo | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: true; dev?: DevDeliveryInfo }>("/api/auth/forgot-password", {
        method: "POST",
        body: parsed.data,
      });
      // Never reveal whether the email exists.
      setDev(res.dev ?? null);
      setSent(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
        if (err.retryAfterSeconds) {
          setError(`${err.message} (about ${err.retryAfterSeconds}s)`);
        } else {
          setError(err.message || "Unable to process your request. Try again.");
        }
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (sent) {
    const resetHref = `/auth/reset-password?${new URLSearchParams({
      email: email.trim(),
      ...(dev?.code ? { code: dev.code } : {}),
    }).toString()}`;
    return (
      <AuthShell
        title="Check your inbox"
        subtitle={
          <>
            If an account exists for <span className="font-medium text-text">{email.trim()}</span>, a 6-digit reset code is
            on its way. It expires in 30 minutes and can only be used once.
          </>
        }
        footer={
          <>
            Remembered it?{" "}
            <Link href="/auth/login" className="font-medium no-underline hover:underline">
              Back to sign in
            </Link>
          </>
        }
      >
        <div className="space-y-4">
          <DevCodeNotice dev={dev} purpose="reset" email={email.trim()} />
          <Button className="w-full" size="lg" onClick={() => router.push(resetHref)}>
            <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" /> Enter reset code
          </Button>
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setSent(false);
              setDev(null);
            }}
          >
            Use a different email
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email address for your account and we'll send you a 6-digit code to choose a new password."
      footer={
        <>
          Remembered it?{" "}
          <Link href="/auth/login" className="font-medium no-underline hover:underline">
            Back to sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <FormError message={error} /> : null}
        <Field label="Email" htmlFor="forgot-email" error={fieldErrors.email}>
          <Input
            id="forgot-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            maxLength={254}
            error={Boolean(fieldErrors.email)}
            autoFocus
          />
        </Field>
        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
          {submitting ? "Sending…" : "Send reset code"}
        </Button>
        <p className="text-center text-xs text-fg-muted">
          Already have a code?{" "}
          <Link href="/auth/reset-password" className="no-underline hover:underline">
            Enter it on the reset page
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
