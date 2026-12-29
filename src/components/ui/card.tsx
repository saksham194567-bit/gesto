"use client";

import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...classes: (string | undefined | null | false)[]): string {
  return twMerge(clsx(...classes));
}

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  padding?: "none" | "sm" | "md" | "lg";
}

export function Card({
  children,
  className,
  elevated = false,
  padding = "md",
}: CardProps) {
  const pad = {
    none: "",
    sm: "p-4",
    md: "p-6",
    lg: "p-8",
  }[padding];
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-surface/50 backdrop-blur-sm shadow-[var(--color-shadow)]",
        elevated && "shadow-[var(--color-shadow)] border-emerald/10",
        pad,
        className,
      )}
    >
      {children}
    </div>
  );
}

export type CardHeaderProps = React.HTMLAttributes<HTMLDivElement>;
export function CardHeader({ children, className }: CardHeaderProps) {
  return (
    <div className={cn("flex flex-col space-y-1.5 pb-2", className)}>{children}</div>
  );
}

export type CardTitleProps = React.HTMLAttributes<HTMLHeadingElement>;
export function CardTitle({ children, className }: CardTitleProps) {
  return (
    <h3 className={cn("text-lg font-semibold text-text tracking-tight", className)}>{children}</h3>
  );
}

export type CardContentProps = React.HTMLAttributes<HTMLDivElement>;
export function CardContent({ children, className }: CardContentProps) {
  return <div className={cn("pt-1", className)}>{children}</div>;
}
