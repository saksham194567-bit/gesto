"use client";

import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...classes: (string | undefined | null | false)[]): string {
  return twMerge(clsx(...classes));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "secondary" | "outline" | "ghost" | "danger" | "link";
  size?: "sm" | "md" | "lg" | "icon";
}

function variantClass(v: ButtonProps["variant"]): string {
  switch (v) {
    case "default":
      return "bg-emerald text-obsidian hover:bg-mint hover:text-obsidian shadow-[0_0_0_1px_rgba(0,230,118,0.20)]";
    case "secondary":
      return "bg-elevated text-text hover:bg-surface border border-emerald/20 hover:bg-emerald/10";
    case "outline":
      return "border border-emerald/30 text-text hover:bg-emerald/10";
    case "ghost":
      return "hover:bg-elevated text-text";
    case "danger":
      return "bg-rose/10 text-rose hover:bg-rose/20 border border-rose/20";
    case "link":
      return "text-emerald underline-offset-4 hover:underline bg-transparent";
    default:
      return "bg-emerald text-obsidian hover:bg-mint hover:text-obsidian";
  }
}

function sizeClass(s: ButtonProps["size"]): string {
  switch (s) {
    case "sm": return "h-8 px-3 text-sm";
    case "md": return "h-10 px-4 text-sm";
    case "lg": return "h-12 px-6 text-base";
    case "icon": return "h-10 w-10";
    default: return "h-10 px-4 text-sm";
  }
}

export function Button({ className, variant = "default", size = "md", ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
        variantClass(variant),
        sizeClass(size),
        className,
      )}
      {...props}
    />
  );
}
