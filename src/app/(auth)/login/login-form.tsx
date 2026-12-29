"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/form";
import { AuthShell, FormError } from "@/components/auth/auth-shell";
import { apiFetch, ApiError } from "@/lib/client/api";
import { firstFieldErrors } from "@/lib/client/cn";
import { loginSchema } from "@/lib/validation/schemas";
import type { SessionUser } from "@/lib/types";

function safeCallback(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  return raw;
}

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeCallback(searchParams.get("callbackUrl"));
  const justReset = searchParams.get("reset") === "1";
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

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const fe = firstFieldErrors(parsed.error.flatten().fieldErrors);
      setFieldErrors(fe);
      setError("Please fix the highlighted fields.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ user: SessionUser }>("/api/auth/login", {
        method: "POST",
        body: parsed.data,
      });
      if (!res.user.emailVerified) {
        router.replace(`/auth/verify-email?email=${encodeURIComponent(res.user.email)}`);
        return;
      }
      router.replace(callbackUrl ?? "/app/dashboard");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
        const wait = err.retryAfterSeconds ? ` (about ${err.retryAfterSeconds}s)` : "";
        setError(`${err.message || "Unable to sign in. Try again."}${wait}`);
      } else {
        setError("Something went wrong. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to pick up where your plan left off."
      footer={
        <>
          New to Gesto?{" "}
          <Link href="/auth/register" className="font-medium no-underline hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {justReset ? (
          <div role="status" className="rounded-xl border border-emerald/30 bg-emerald/10 px-3 py-2.5 text-sm text-emerald">
            Your password was reset. Sign in with your new password.
          </div>
        ) : null}
        {error ? <FormError message={error} /> : null}

        <Field label="Email" htmlFor="login-email" error={fieldErrors.email}>
          <Input
            id="login-email"
            name="email"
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

        <Field label="Password" htmlFor="login-password" error={fieldErrors.password}>
          <div className="relative">
            <Input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              autoComplete="current-password"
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

        <div className="flex justify-end">
          <Link href="/auth/forgot-password" className="text-xs font-medium no-underline hover:underline">
            Forgot your password?
          </Link>
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={submitting}>
          {submitting ? (
            "Signing in…"
          ) : (
            <>
              <LogIn className="mr-2 h-4 w-4" aria-hidden="true" /> Sign in
            </>
          )}
        </Button>
      </form>
    </AuthShell>
  );
}
