"use client";

import { AVATAR_PRESETS } from "@/lib/domain/constants";
import { cn } from "@/lib/client/cn";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "G";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase().slice(0, 2);
}

/** Renders the user's avatar: uploaded image, preset gradient, or initials. */
export function Avatar({
  name,
  avatar,
  size = "md",
  className,
}: {
  name: string;
  avatar: string | null | undefined;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const sizeCls = {
    sm: "h-7 w-7 text-[11px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
    xl: "h-20 w-20 text-xl",
  }[size];

  if (avatar && avatar.startsWith("data:image/")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatar}
        alt={`${name}'s avatar`}
        className={cn("shrink-0 rounded-xl border border-border object-cover", sizeCls, className)}
      />
    );
  }

  const preset = AVATAR_PRESETS.find((p) => p.id === avatar);
  if (preset) {
    return (
      <span
        role="img"
        aria-label={`${name}'s avatar (${preset.label})`}
        className={cn(
          "flex shrink-0 items-center justify-center rounded-xl border border-border font-semibold text-obsidian shadow-[var(--color-shadow-inner)]",
          sizeCls,
          className,
        )}
        style={{ background: preset.gradient }}
      >
        {initialsOf(name)}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-xl border border-emerald/25 bg-emerald/10 font-semibold text-emerald shadow-[var(--color-shadow-inner)]",
        sizeCls,
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}
