"use client";

/** Theme cookie helpers. The server sets `gesto_theme` on preference changes;
   the client reads it on mount and applies a class to <html> so Tailwind
   dark/light variants work without FOUC. */

export type Theme = "dark" | "light" | "system";

const THEME_KEY = "gesto_theme";

export function readThemeCookie(): Theme {
  if (typeof document === "undefined") return "system";
  const match = document.cookie.match(/(?:^|; )gesto_theme=([^;]+)/);
  const raw = match ? decodeURIComponent(match[1]) : null;
  if (raw === "dark" || raw === "light" || raw === "system") return raw;
  return "system";
}

export function writeThemeCookie(value: Theme): void {
  if (typeof document === "undefined") return;
  document.cookie = `${THEME_KEY}=${encodeURIComponent(value)}; path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 365}`;
}

export function resolveTheme(pref: Theme): "dark" | "light" {
  if (pref === "system") {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      return "dark";
    }
    return "light";
  }
  return pref;
}

export function applyThemeClass(pref: Theme): void {
  if (typeof document === "undefined") return;
  const resolved = resolveTheme(pref);
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.classList.toggle("light", resolved !== "dark");
  document.documentElement.style.colorScheme = resolved === "dark" ? "dark" : "light";
}

export function watchTheme(pref: Theme, onChange: (resolved: "dark" | "light") => void): () => void {
  applyThemeClass(pref);
  if (pref !== "system") return () => {};

  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => onChange(resolveTheme("system"));
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}
