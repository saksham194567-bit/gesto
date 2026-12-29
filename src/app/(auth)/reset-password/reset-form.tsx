"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, FormError, passwordStrengthHint } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { resetPasswordSchema } from "@/lib/validation/schemas";

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tokenParam = searchParams.get("token") ?? "";
  const emailParam = searchParams.get("email") ?? "";
  const codeParam = (searchParams.get("code") ?? "").replace(/\D/g, "").slice(0, 6);

  const [email, setEmail] = useState(emailParam);
  const [code, setCode] = useState(codeParam);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [reset, setReset] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});

    if (password !== confirm) {
      setFieldErrors({ confirm: "Passwords don't match" });
      return;
    }

    const raw: { token?: string; email?: string; code?: string; password: string } = { password };
    if (tokenParam) raw.token = tokenParam;
    else {
      raw.code = code;
      if (email.trim()) raw.email = email.trim();
    }

    const parsed = resetPasswordSchema.safeParse(raw);
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      setError("Please fix the highlighted fields.");
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch("/api/auth/reset-password", { method: "POST", body: parsed.data });
      setReset(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
        setError(err.message || "Unable to reset your password. Try again.");
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (reset) {
    return (
      <AuthShell
        title="Password reset"
        subtitle="Your password has been changed, and every existing session was signed out for safety."
      >
        <Button className="w-full" size="lg" onClick={() => router.replace("/auth/login?reset=1")}>
          Sign in with your new password
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={
        tokenParam
          ? "Your reset link is verified. Pick a new password for your account."
          : "Enter the 6-digit reset code we emailed you, then choose a new password."
      }
      footer={
        <>
          Didn&apos;t get a code?{" "}
          <Link href="/auth/forgot-password" className="font-medium no-underline hover:underline">
            Request a new one
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <FormError message={error} /> : null}

        {!tokenParam ? (
          <>
            {!emailParam ? (
              <Field label="Email address" htmlFor="reset-email" error={fieldErrors.email}>
                <Input
                  id="reset-email"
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
            <Field label="6-digit reset code" htmlFor="reset-code" error={fieldErrors.code}>
              <Input
                id="reset-code"
                name="code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                error={Boolean(fieldErrors.code)}
                className="text-center font-mono text-2xl tracking-[0.45em] placeholder:tracking-[0.3em]"
              />
            </Field>
          </>
        ) : null}

        <Field
          label="New password"
          htmlFor="reset-password"
          error={fieldErrors.password}
          hint={passwordStrengthHint()}
        >
          <div className="relative">
            <Input
              id="reset-password"
              name="new-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Choose a strong password"
              autoComplete="new-password"
              maxLength={128}
              error={Boolean(fieldErrors.password)}
              className="pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-fg-muted transition-colors hover:text-text"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>

        <Field label="Confirm new password" htmlFor="reset-confirm" error={fieldErrors.confirm}>
          <Input
            id="reset-confirm"
            name="confirm-password"
            type={showPassword ? "text" : "password"}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat your new password"
            autoComplete="new-password"
            maxLength={128}
            error={Boolean(fieldErrors.confirm)}
          />
        </Field>

        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
          {submitting ? "Resetting…" : "Reset password"}
        </Button>
      </form>
    </AuthShell>
  );
}
