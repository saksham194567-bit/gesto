"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  AlertTriangle,
  Check,
  Clock,
  CloudDownload,
  Globe,
  ImageUp,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MailCheck,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  Trash2,
  UserRound,
} from "lucide-react";
import { useMe, useSessions } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/ui/avatar";
import { Badge, ErrorState, LoadingState, PageHeader } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import { applyThemeClass, writeThemeCookie, type Theme } from "@/lib/client/theme";
import { AVATAR_PRESETS, LIMITS, PASSWORD_MIN_LENGTH } from "@/lib/domain/constants";
import {
  formatInstantDateTime,
  formatInstantDate,
  listTimeZones,
  type DateFormat,
  type TimeFormat,
} from "@/lib/domain/dates";
import { changePasswordSchema, deleteAccountSchema, updatePreferencesSchema, updateProfileSchema } from "@/lib/validation/schemas";
import type { SessionUser } from "@/lib/types";

type TabKey = "profile" | "preferences" | "security" | "data";

const TABS: { key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: "profile", label: "Profile", icon: UserRound },
  { key: "preferences", label: "Preferences", icon: Palette },
  { key: "security", label: "Security", icon: ShieldCheck },
  { key: "data", label: "Data & account", icon: CloudDownload },
];

interface DevInfo {
  code?: string;
  link?: string;
}

function isTab(v: string | null): v is TabKey {
  return v === "profile" || v === "preferences" || v === "security" || v === "data";
}

export function SettingsView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tabParam = searchParams.get("tab");
  const tab: TabKey = isTab(tabParam) ? tabParam : "profile";
  const { data, error, isLoading, mutate } = useMe();
  const user = data?.user ?? null;

  const setTab = (next: TabKey) => {
    router.replace(`/app/settings?tab=${next}`, { scroll: false });
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your profile, how Gesto looks and behaves, security, and your data."
      />

      <div role="tablist" aria-label="Settings sections" className="mb-5 flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm",
                active ? "bg-emerald/15 text-emerald" : "text-fg-muted hover:bg-elevated hover:text-text",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {isLoading && !user ? (
        <LoadingState label="Loading your settings…" />
      ) : error && !user ? (
        <ErrorState title="Couldn't load your account" message={error.message} onRetry={() => void mutate()} />
      ) : user ? (
        <>
          {tab === "profile" ? <ProfileTab user={user} onUserChanged={() => void mutate()} /> : null}
          {tab === "preferences" ? <PreferencesTab user={user} onUserChanged={() => void mutate()} /> : null}
          {tab === "security" ? <SecurityTab user={user} onUserChanged={() => void mutate()} /> : null}
          {tab === "data" ? <DataTab user={user} /> : null}
        </>
      ) : null}
    </div>
  );
}

// ── Profile tab ──────────────────────────────────────────────────────────────

async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error("Choose a PNG, JPEG or WebP image.");
  }
  if (file.size > 8 * 1024 * 1024) throw new Error("That image is larger than 8 MB. Pick a smaller one.");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("That image couldn't be decoded."));
    image.src = dataUrl;
  });
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't process images.");
  const scale = Math.max(size / img.width, size / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  for (const quality of [0.86, 0.75, 0.62, 0.5]) {
    const out = canvas.toDataURL("image/jpeg", quality);
    if (out.length <= LIMITS.avatarDataUrlMaxBytes) return out;
  }
  throw new Error("That image is too detailed to use as an avatar. Try a simpler or smaller image.");
}

function ProfileTab({ user, onUserChanged }: { user: SessionUser; onUserChanged: () => void }) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [email, setEmail] = useState(user.email);
  const [avatar, setAvatar] = useState<string | null>(user.avatar);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [dev, setDev] = useState<DevInfo | null>(null);

  useEffect(() => {
    setDisplayName(user.displayName);
    setEmail(user.email);
  }, [user.displayName, user.email]);

  useEffect(() => {
    setAvatar(user.avatar);
  }, [user.avatar]);

  const selectedPreset = avatar && AVATAR_PRESETS.some((p) => p.id === avatar) ? avatar : null;
  const isImage = Boolean(avatar && avatar.startsWith("data:"));

  const saveProfile = async (override?: { avatar: string | null }) => {
    if (saving) return;
    setFormError(null);
    setErrors({});
    setDev(null);
    const nextAvatar = override ? override.avatar : avatar;
    const payload: { displayName?: string; email?: string; avatar?: string | null } = {};
    if (displayName.trim() !== user.displayName) payload.displayName = displayName;
    if (email.trim().toLowerCase() !== user.email.toLowerCase()) payload.email = email;
    if (nextAvatar !== user.avatar) payload.avatar = nextAvatar;
    if (Object.keys(payload).length === 0) {
      toast({ tone: "info", title: "Nothing to save", description: "Your profile is already up to date." });
      return;
    }
    const parsed = updateProfileSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ user: SessionUser; verificationRequired: boolean; emailSent: boolean; dev?: DevInfo }>(
        "/api/account",
        { method: "PATCH", body: payload },
      );
      onUserChanged();
      if (override) setAvatar(nextAvatar);
      if (res.verificationRequired) {
        setDev(res.dev ?? null);
        toast({
          tone: "info",
          title: "Check your inbox",
          description: res.emailSent || res.dev
            ? "We sent a verification code to your new email address. Verify it to keep using your planner."
            : "Your email changed, but we couldn't send a verification message. Use “Resend verification email” in Security.",
        });
      } else {
        toast({ tone: "success", title: "Profile updated" });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        if (err.fieldErrors) setErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  const onPickFile = async (file: File | null) => {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setFormError(null);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      setAvatar(dataUrl);
      await saveProfile({ avatar: dataUrl });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't use that image.");
    } finally {
      setAvatarBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-4">
      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Profile
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5 px-5 pb-5 pt-3">
          {formError ? (
            <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
              {formError}
            </div>
          ) : null}
          {dev?.code ? (
            <div className="rounded-lg border border-amber/30 bg-amber/10 px-3 py-2.5 text-sm text-amber">
              Development email transport is active. Your verification code is{" "}
              <span className="font-mono font-semibold">{dev.code}</span> —{" "}
              <a href="/auth/verify-email" className="underline">
                go to verification
              </a>
              .
            </div>
          ) : null}

          {/* Avatar */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <Avatar name={displayName || user.displayName} avatar={avatar} size="xl" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="text-sm font-medium text-text">Avatar</p>
                <p className="text-xs text-fg-muted">Pick a colour, upload a photo, or use your initials.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {AVATAR_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-label={`Use ${p.label} avatar`}
                    aria-pressed={selectedPreset === p.id}
                    title={p.label}
                    onClick={() => {
                      setAvatar(p.id);
                      void saveProfile({ avatar: p.id });
                    }}
                    disabled={saving || avatarBusy}
                    className={cn(
                      "h-8 w-8 rounded-full border-2 transition-transform hover:scale-105 disabled:opacity-60",
                      selectedPreset === p.id ? "border-text" : "border-transparent",
                    )}
                    style={{ background: p.gradient }}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(e) => void onPickFile(e.target.files?.[0] ?? null)}
                />
                <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={saving || avatarBusy}>
                  {avatarBusy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ImageUp className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                  {avatarBusy ? "Uploading…" : isImage ? "Replace photo" : "Upload photo"}
                </Button>
                {isImage || selectedPreset ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAvatar(null);
                      void saveProfile({ avatar: null });
                    }}
                    disabled={saving || avatarBusy}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
              <p className="text-[11px] text-fg-muted">Photos are resized to 256×256 and stored with your account. PNG, JPEG or WebP up to 8 MB.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Display name" htmlFor="profile-name" error={errors.displayName}>
              <Input
                id="profile-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
                error={Boolean(errors.displayName)}
                autoComplete="name"
              />
            </Field>
            <Field
              label="Email address"
              htmlFor="profile-email"
              error={errors.email}
              hint={
                user.emailVerified
                  ? "Changing your email requires verifying the new address."
                  : "This email isn't verified yet."
              }
            >
              <Input
                id="profile-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={254}
                error={Boolean(errors.email)}
                autoComplete="email"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
            <p className="text-xs text-fg-muted">
              Member since {formatInstantDate(user.createdAt, "us")} ·{" "}
              {user.emailVerified ? (
                <span className="inline-flex items-center gap-1 text-emerald">
                  <MailCheck className="h-3 w-3" aria-hidden="true" /> Email verified
                </span>
              ) : (
                <span className="text-amber">Email not verified</span>
              )}
            </p>
            <Button onClick={() => void saveProfile()} disabled={saving || avatarBusy}>
              {saving ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ── Preferences tab ──────────────────────────────────────────────────────────

function PreferencesTab({ user, onUserChanged }: { user: SessionUser; onUserChanged: () => void }) {
  const { toast } = useToast();
  const prefs = user.preferences;
  const zones = useMemo(() => listTimeZones(), []);
  const [theme, setTheme] = useState<Theme>(prefs.theme);
  const [timezone, setTimezone] = useState(prefs.timezone);
  const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(prefs.weekStartsOn);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(prefs.timeFormat);
  const [dateFormat, setDateFormat] = useState<DateFormat>(prefs.dateFormat);
  const [saving, setSaving] = useState(false);
  const [themeBusy, setThemeBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setTheme(prefs.theme);
    setTimezone(prefs.timezone);
    setWeekStartsOn(prefs.weekStartsOn);
    setTimeFormat(prefs.timeFormat);
    setDateFormat(prefs.dateFormat);
  }, [prefs.theme, prefs.timezone, prefs.weekStartsOn, prefs.timeFormat, prefs.dateFormat]);

  const browserTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return "UTC";
    }
  }, []);

  const [previewNow] = useState(() => Date.now());
  const preview = formatInstantDateTime(previewNow, timezone, timeFormat, dateFormat);

  const changeTheme = async (next: Theme) => {
    if (themeBusy) return;
    const prev = theme;
    setTheme(next);
    setThemeBusy(true);
    applyThemeClass(next);
    writeThemeCookie(next);
    try {
      await apiFetch("/api/account/preferences", { method: "PATCH", body: { theme: next } });
      onUserChanged();
    } catch (err) {
      setTheme(prev);
      applyThemeClass(prev);
      writeThemeCookie(prev);
      toast({
        tone: "error",
        title: "Couldn't change theme",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setThemeBusy(false);
    }
  };

  const save = async () => {
    if (saving) return;
    setErrors({});
    const payload = { timezone, weekStartsOn, timeFormat, dateFormat };
    const parsed = updatePreferencesSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      await apiFetch("/api/account/preferences", { method: "PATCH", body: payload });
      onUserChanged();
      toast({ tone: "success", title: "Preferences saved" });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) setErrors(err.fieldErrors);
        toast({ tone: "error", title: "Couldn't save preferences", description: err.message });
      } else {
        toast({ tone: "error", title: "Couldn't save preferences", description: "Please try again." });
      }
    } finally {
      setSaving(false);
    }
  };

  const themeOptions: { value: Theme; label: string; icon: React.ComponentType<{ className?: string }>; hint: string }[] = [
    { value: "dark", label: "Obsidian", icon: Moon, hint: "Dark emerald glass" },
    { value: "light", label: "Daylight", icon: Sun, hint: "Light and airy" },
    { value: "system", label: "System", icon: Monitor, hint: "Match your device" },
  ];

  return (
    <div className="space-y-4">
      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Palette className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Appearance
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-5 pt-3">
          <div role="radiogroup" aria-label="Theme" className="grid gap-3 sm:grid-cols-3">
            {themeOptions.map((o) => {
              const Icon = o.icon;
              const active = theme === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => void changeTheme(o.value)}
                  disabled={themeBusy}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:opacity-70",
                    active ? "border-emerald/50 bg-emerald/10" : "border-border hover:border-emerald/30 hover:bg-elevated/40",
                  )}
                >
                  <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg border", active ? "border-emerald/30 bg-emerald/15 text-emerald" : "border-border text-fg-muted")}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className={cn("block text-sm font-medium", active ? "text-emerald" : "text-text")}>{o.label}</span>
                    <span className="block text-xs text-fg-muted">{o.hint}</span>
                  </span>
                  {active ? <Check className="ml-auto h-4 w-4 shrink-0 text-emerald" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-fg-muted">The theme is applied instantly and saved to your account, so it follows you across devices.</p>
        </CardContent>
      </Card>

      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Region &amp; format
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 px-5 pb-5 pt-3">
          <Field
            label="Time zone"
            htmlFor="pref-timezone"
            error={errors.timezone}
            hint={`Calendar events, “today” and analytics use this zone. Browser time zone: ${browserTz}.`}
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                id="pref-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                error={Boolean(errors.timezone)}
                className="min-w-0 flex-1"
              >
                {!zones.includes(timezone) ? <option value={timezone}>{timezone}</option> : null}
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
              <Button type="button" variant="outline" onClick={() => setTimezone(browserTz)} disabled={timezone === browserTz}>
                Use browser ({browserTz})
              </Button>
            </div>
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Week starts on" htmlFor="pref-week-start" error={errors.weekStartsOn}>
              <Select
                id="pref-week-start"
                value={String(weekStartsOn)}
                onChange={(e) => setWeekStartsOn(e.target.value === "0" ? 0 : 1)}
              >
                <option value="1">Monday</option>
                <option value="0">Sunday</option>
              </Select>
            </Field>
            <Field label="Time format" htmlFor="pref-time-format" error={errors.timeFormat}>
              <Select
                id="pref-time-format"
                value={timeFormat}
                onChange={(e) => setTimeFormat(e.target.value as TimeFormat)}
              >
                <option value="24h">24-hour (14:30)</option>
                <option value="12h">12-hour (2:30 PM)</option>
              </Select>
            </Field>
            <Field label="Date format" htmlFor="pref-date-format" error={errors.dateFormat}>
              <Select
                id="pref-date-format"
                value={dateFormat}
                onChange={(e) => setDateFormat(e.target.value as DateFormat)}
              >
                <option value="us">US — Dec 29, 2026</option>
                <option value="eu">EU — 29 Dec 2026</option>
                <option value="iso">ISO — 2026-12-29</option>
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-elevated/40 px-3.5 py-2.5 text-xs">
            <Clock className="h-3.5 w-3.5 text-emerald" aria-hidden="true" />
            <span className="text-fg-muted">Preview:</span>
            <span className="font-medium text-text">{preview}</span>
            <Badge tone="neutral">{timezone}</Badge>
          </div>

          <div className="flex justify-end border-t border-border/70 pt-4">
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? "Saving…" : "Save preferences"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ── Security tab ─────────────────────────────────────────────────────────────

function describeAgent(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X|Macintosh/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /iPhone|iPad|iOS/.test(ua)
          ? "iOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} on ${os}` : browser;
}

function SecurityTab({ user, onUserChanged }: { user: SessionUser; onUserChanged: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const { mutate: globalMutate } = useSWRConfig();
  const { data: sessionsData, error: sessionsError, isLoading: sessionsLoading, mutate: mutateSessions } = useSessions();
  const sessions = sessionsData?.sessions ?? [];
  const [tz, setTz] = useState(user.preferences.timezone);
  useEffect(() => setTz(user.preferences.timezone), [user.preferences.timezone]);

  // Email verification
  const [resending, setResending] = useState(false);
  const resendVerification = async () => {
    if (resending) return;
    setResending(true);
    try {
      const res = await apiFetch<{ ok: true; alreadyVerified?: boolean; emailSent?: boolean; dev?: DevInfo }>(
        "/api/auth/resend-verification",
        { method: "POST", body: {} },
      );
      if (res.alreadyVerified) {
        toast({ tone: "success", title: "Already verified", description: "Your email address is confirmed." });
        onUserChanged();
      } else if (res.dev?.code) {
        toast({
          tone: "info",
          title: "Verification code generated",
          description: `Dev transport: code ${res.dev.code}. Open the verify page to enter it.`,
          duration: 12000,
        });
      } else {
        toast({
          tone: res.emailSent ? "success" : "info",
          title: res.emailSent ? "Verification email sent" : "Email delivery is not configured",
          description: res.emailSent
            ? "Check your inbox for the 6-digit code."
            : "No email transport is configured on the server, so no message was sent.",
        });
      }
    } catch (err) {
      const msg =
        err instanceof ApiError && err.retryAfterSeconds
          ? `Please wait ${err.retryAfterSeconds}s before requesting another code.`
          : err instanceof Error
            ? err.message
            : "Please try again.";
      toast({ tone: "error", title: "Couldn't send verification email", description: msg });
    } finally {
      setResending(false);
    }
  };

  // Password change
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSaving, setPwSaving] = useState(false);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwSaving) return;
    setPwError(null);
    setPwErrors({});
    if (newPassword !== confirmPassword) {
      setPwErrors({ confirmPassword: "Passwords don't match" });
      return;
    }
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setPwErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiFetch<{ ok: true; revokedOtherSessions: number }>("/api/account/password", {
        method: "POST",
        body: parsed.data,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast({
        tone: "success",
        title: "Password updated",
        description:
          res.revokedOtherSessions > 0
            ? `${res.revokedOtherSessions} other ${res.revokedOtherSessions === 1 ? "session was" : "sessions were"} signed out.`
            : "Use your new password the next time you sign in.",
      });
      await mutateSessions();
    } catch (err) {
      if (err instanceof ApiError) {
        setPwError(err.message);
        if (err.fieldErrors) setPwErrors(err.fieldErrors);
      } else {
        setPwError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      setPwSaving(false);
    }
  };

  // Session management
  const [confirmAction, setConfirmAction] = useState<"others" | "all" | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const revokeSession = async (sessionId: string) => {
    if (revokingId) return;
    setRevokingId(sessionId);
    try {
      await apiFetch("/api/account/sessions", { method: "DELETE", body: { scope: "one", sessionId } });
      toast({ tone: "success", title: "Session signed out" });
      await mutateSessions();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't sign out that session",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setRevokingId(null);
    }
  };

  const revokeScope = async (scope: "others" | "all") => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: true; revoked: number }>("/api/account/sessions", {
        method: "DELETE",
        body: { scope },
      });
      setConfirmAction(null);
      if (scope === "all") {
        toast({ tone: "success", title: "Signed out everywhere", description: `${res.revoked} ${res.revoked === 1 ? "session" : "sessions"} ended.` });
        void globalMutate(() => true, undefined, { revalidate: false });
        router.replace("/auth/login");
        return;
      }
      toast({
        tone: "success",
        title: "Other sessions signed out",
        description: `${res.revoked} ${res.revoked === 1 ? "session" : "sessions"} ended. This device stays signed in.`,
      });
      await mutateSessions();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update sessions",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const otherSessions = sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-4">
      {/* Email verification */}
      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <MailCheck className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Email verification
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 pt-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 text-sm text-text">
              <span className="truncate">{user.email}</span>
              {user.emailVerified ? (
                <Badge tone="emerald">
                  <Check className="h-3 w-3" aria-hidden="true" /> Verified
                </Badge>
              ) : (
                <Badge tone="amber">Not verified</Badge>
              )}
            </p>
            <p className="mt-1 text-xs text-fg-muted">
              {user.emailVerified
                ? "Your email is confirmed. Verifying a new email address re-locks the planner until it's confirmed."
                : "Planner tools stay locked until you verify your email with the 6-digit code we sent you."}
            </p>
          </div>
          {!user.emailVerified ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void resendVerification()} disabled={resending}>
                {resending ? "Sending…" : "Resend code"}
              </Button>
              <Button onClick={() => router.push("/auth/verify-email")}>Enter code</Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Password */}
      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Change password
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-5 pt-3">
          <form onSubmit={changePassword} className="space-y-4" noValidate>
            {pwError ? (
              <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
                {pwError}
              </div>
            ) : null}
            <Field label="Current password" htmlFor="pw-current" error={pwErrors.currentPassword}>
              <Input
                id="pw-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                error={Boolean(pwErrors.currentPassword)}
                maxLength={128}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="New password"
                htmlFor="pw-new"
                error={pwErrors.newPassword}
                hint={`At least ${PASSWORD_MIN_LENGTH} characters with a letter and a number`}
              >
                <Input
                  id="pw-new"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  error={Boolean(pwErrors.newPassword)}
                  maxLength={128}
                />
              </Field>
              <Field label="Confirm new password" htmlFor="pw-confirm" error={pwErrors.confirmPassword}>
                <Input
                  id="pw-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  error={Boolean(pwErrors.confirmPassword)}
                  maxLength={128}
                />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="text-xs text-fg-muted">Changing your password signs out every other device.</p>
              <Button type="submit" disabled={pwSaving || !currentPassword || !newPassword}>
                {pwSaving ? "Updating…" : "Update password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Sessions */}
      <Card padding="none">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Laptop className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Active sessions
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmAction("others")} disabled={busy || otherSessions === 0}>
              <LogOut className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Sign out other sessions
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirmAction("all")} disabled={busy}>
              Sign out everywhere
            </Button>
          </div>
        </CardHeader>
        <CardContent className="px-5 pb-5 pt-3">
          <p className="mb-3 text-xs text-fg-muted">
            Sessions last up to 30 days of activity and expire 90 days after sign-in at the latest. You&apos;ve been signed
            in since {formatInstantDate(user.createdAt, user.preferences.dateFormat)} on this account.
          </p>
          {sessionsLoading && !sessionsData ? (
            <LoadingState label="Loading sessions…" />
          ) : sessionsError && !sessionsData ? (
            <ErrorState title="Couldn't load sessions" message={sessionsError.message} onRetry={() => void mutateSessions()} />
          ) : sessions.length === 0 ? (
            <p className="py-4 text-center text-sm text-fg-muted">No active sessions were found.</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {sessions.map((s) => (
                <li key={s.id} className="flex flex-wrap items-start gap-3 py-3">
                  <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", s.current ? "border-emerald/30 bg-emerald/10 text-emerald" : "border-border text-fg-muted")}>
                    {s.current ? <Monitor className="h-4 w-4" aria-hidden="true" /> : <Laptop className="h-4 w-4" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text">
                      {describeAgent(s.userAgent)}
                      {s.current ? <Badge tone="emerald">This device</Badge> : null}
                    </p>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      Signed in {formatInstantDateTime(s.createdAt, tz, user.preferences.timeFormat, user.preferences.dateFormat)} · last active{" "}
                      {formatInstantDateTime(s.lastSeenAt, tz, user.preferences.timeFormat, user.preferences.dateFormat)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-fg-subtle">
                      Expires {formatInstantDateTime(s.expiresAt, tz, user.preferences.timeFormat, user.preferences.dateFormat)}
                      {s.ip ? ` · IP ${s.ip}` : ""}
                    </p>
                  </div>
                  {!s.current ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void revokeSession(s.id)}
                      disabled={revokingId === s.id || busy}
                    >
                      {revokingId === s.id ? "Signing out…" : "Sign out"}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === "all" ? "Sign out everywhere?" : "Sign out other sessions?"}
        description={
          confirmAction === "all"
            ? "Every session, including this device, will be signed out. You'll need to sign in again."
            : `This will sign out ${otherSessions} other ${otherSessions === 1 ? "session" : "sessions"}. This device stays signed in.`
        }
        confirmLabel={confirmAction === "all" ? "Sign out everywhere" : "Sign out other sessions"}
        busy={busy}
        onClose={() => {
          if (!busy) setConfirmAction(null);
        }}
        onConfirm={() => confirmAction && void revokeScope(confirmAction)}
      />
    </div>
  );
}

// ── Data tab ─────────────────────────────────────────────────────────────────

function DataTab({ user }: { user: SessionUser }) {
  const router = useRouter();
  const { toast } = useToast();
  const { mutate: globalMutate } = useSWRConfig();
  const [exporting, setExporting] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const exportData = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await fetch("/api/account/export", { credentials: "include", cache: "no-store" });
      if (!res.ok) {
        let message = "Export failed. Please try again.";
        try {
          const body = (await res.json()) as { error?: { message?: string } };
          if (body.error?.message) message = body.error.message;
        } catch {
          /* ignore */
        }
        throw new Error(message);
      }
      const text = await res.text();
      const blob = new Blob([text], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gesto-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ tone: "success", title: "Export downloaded", description: "Your data was saved as a JSON file." });
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't export your data",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setExporting(false);
    }
  };

  const askDelete = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setErrors({});
    const parsed = deleteAccountSchema.safeParse({ password, confirm: confirmText });
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setConfirmOpen(true);
  };

  const deleteAccount = async () => {
    if (deleting) return;
    const parsed = deleteAccountSchema.safeParse({ password, confirm: confirmText });
    if (!parsed.success) {
      setConfirmOpen(false);
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setDeleting(true);
    try {
      await apiFetch("/api/account", { method: "DELETE", body: parsed.data });
      setConfirmOpen(false);
      toast({ tone: "success", title: "Account deleted", description: "Your account and all of your data have been removed." });
      void globalMutate(() => true, undefined, { revalidate: false });
      router.replace("/auth/login");
    } catch (err) {
      setConfirmOpen(false);
      if (err instanceof ApiError) {
        setFormError(err.message);
        if (err.fieldErrors) setErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card padding="none">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <CloudDownload className="h-[18px] w-[18px] text-emerald" aria-hidden="true" /> Export your data
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 pt-3">
          <div className="min-w-0 max-w-xl">
            <p className="text-sm text-text">Download a complete JSON copy of your workspace.</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              Includes your profile and preferences, tasks, events (with repeat rules and exceptions), habits and entries,
              goals and milestones, notes, and mind maps. The file is generated on demand from your live records. Keep it
              somewhere safe — it contains your personal data.
            </p>
          </div>
          <Button variant="outline" onClick={() => void exportData()} disabled={exporting}>
            <CloudDownload className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {exporting ? "Preparing…" : "Download JSON export"}
          </Button>
        </CardContent>
      </Card>

      <Card padding="none" className="border-rose/30">
        <CardHeader className="px-5 pt-5">
          <CardTitle className="flex items-center gap-2 text-base text-rose">
            <AlertTriangle className="h-[18px] w-[18px]" aria-hidden="true" /> Delete account
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-5 pt-3">
          <form onSubmit={askDelete} className="space-y-4" noValidate>
            <p className="max-w-2xl text-sm leading-relaxed text-secondary">
              Deleting your account permanently removes <span className="font-medium text-text">{user.email}</span> and
              every task, event, habit, goal, note and mind map in it. Other signed-in devices are signed out. This can&apos;t
              be undone. Export your data first if you want a copy.
            </p>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
                {formError}
              </div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Confirm your password" htmlFor="delete-password" error={errors.password}>
                <Input
                  id="delete-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  maxLength={128}
                  error={Boolean(errors.password)}
                />
              </Field>
              <Field label="Type DELETE to confirm" htmlFor="delete-confirm" error={errors.confirm}>
                <Input
                  id="delete-confirm"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  maxLength={6}
                  autoComplete="off"
                  error={Boolean(errors.confirm)}
                />
              </Field>
            </div>
            <div className="flex justify-end border-t border-border/70 pt-4">
              <Button type="submit" variant="danger" disabled={deleting || !password || confirmText !== "DELETE"}>
                <Trash2 className="mr-1.5 h-4 w-4" aria-hidden="true" /> Delete my account permanently
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        title="Permanently delete your account?"
        description="This immediately erases your account and all of its data. It cannot be undone or recovered."
        confirmLabel={deleting ? "Deleting…" : "Yes, delete everything"}
        busy={deleting}
        onClose={() => {
          if (!deleting) setConfirmOpen(false);
        }}
        onConfirm={() => void deleteAccount()}
      />
    </div>
  );
}
