"use client";

import * as React from "react";
import { cn } from "@/lib/client/cn";

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export function Textarea({ className, error = false, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        "flex w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text placeholder-fg-muted transition-colors focus-visible:border-emerald/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald disabled:cursor-not-allowed disabled:opacity-50",
        error && "border-rose/50 focus-visible:ring-rose",
        className,
      )}
      {...props}
    />
  );
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
}

export function Select({ className, error = false, children, ...props }: SelectProps) {
  return (
    <select
      className={cn(
        "flex h-10 w-full appearance-none rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text transition-colors focus-visible:border-emerald/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald disabled:cursor-not-allowed disabled:opacity-50 [&>option]:bg-elevated [&>option]:text-text",
        error && "border-rose/50 focus-visible:ring-rose",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export interface FieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}

/** Label + control + inline error/hint. */
export function Field({ label, htmlFor, error, hint, className, children }: FieldProps) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-xs font-medium text-secondary">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-rose">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}

export interface CheckboxProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: React.ReactNode;
}

export function Checkbox({ label, className, ...props }: CheckboxProps) {
  return (
    <label className={cn("flex cursor-pointer items-center gap-2 text-sm text-secondary", className)}>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-border bg-surface accent-[var(--color-emerald)]"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}
