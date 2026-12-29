"use client";

import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...classes: (string | undefined | null | false)[]): string {
  return twMerge(clsx(...classes));
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export function Input({ className, error = false, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "flex h-10 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder-fg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald disabled:cursor-not-allowed disabled:opacity-50",
        error && "border-rose/50 focus-visible:ring-rose",
        className,
      )}
      {...props}
    />
  );
}
