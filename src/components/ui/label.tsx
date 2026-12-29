"use client";

import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...classes: (string | undefined | null | false)[]): string {
  return twMerge(clsx(...classes));
}

export type LabelProps = React.LabelHTMLAttributes<HTMLLabelElement>;

export function Label({ className, ...props }: LabelProps) {
  return (
    <label
      className={cn("px-2 py-1.5 text-sm font-medium text-secondary", className)}
      {...props}
    />
  );
}
