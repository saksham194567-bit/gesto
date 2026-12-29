"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, UserPlus } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, FormError, passwordStrengthHint } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { registerSchema } from "@/lib/validation/schemas";
import type { SessionUser } from "@/lib/types";

export function RegisterForm() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldErrors({});

    let timezone: string | undefined;
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      timezone = undefined;
    }

    const parsed = registerSchema.safeParse({ email, password, displayName, timezone });
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      setError("Please fix the highlighted fields.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: SessionUser; emailSent: boolean; dev?: { code: string } }>("/api/auth/register", {
        method: "POST",
        body: parsed.data,
      });
      const q = new URLSearchParams({ email: res.user.email });
      if (res.dev?.code) q.set("code", res.dev.code);
      router.replace(`/auth/verify-email?${q.toString()}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
        setError(err.message || "Unable to create your account. Try again.");
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your Gesto account"
      subtitle="One calm place for your tasks, calendar, habits, goals, notes and ideas."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/auth/login" className="font-medium no-underline hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error ? <FormError message={error} /> : null}

        <Field label="Display name" htmlFor="reg-name" error={fieldErrors.displayName}>
          <Input
            id="reg-name"
            name="name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Ada Lovelace"
            autoComplete="name"
            maxLength={60}
            error={Boolean(fieldErrors.displayName)}
            autoFocus
          />
        </Field>

        <Field label="Email" htmlFor="reg-email" error={fieldErrors.email}>
          <Input
            id="reg-email"
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            inputMode="email"
            maxLength={254}
            error={Boolean(fieldErrors.email)}
          />
        </Field>

        <Field
          label="Password"
          htmlFor="reg-password"
          error={fieldErrors.password}
          hint={passwordStrengthHint()}
        >
          <div className="relative">
            <Input
              id="reg-password"
              name="password"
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

        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          {submitting ? (
            "Creating your account…"
          ) : (
            <>
              <UserPlus className="mr-2 h-4 w-4" aria-hidden="true" /> Create account
            </>
          )}
        </Button>
        <p className="text-center text-[11px] leading-relaxed text-fg-subtle">
          After signing up we&apos;ll email you a 6-digit code to confirm your address. Your data belongs to you and can be
          exported or deleted at any time.
        </p>
      </form>
    </AuthShell>
  );
}
