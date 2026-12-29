"use client";

import NextLink from "next/link";
import * as React from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...classes: (string | undefined | null | false)[]): string {
  return twMerge(clsx(...classes));
}

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
}

export function Link({ className, href, children, ...props }: LinkProps) {
  return (
    <NextLink href={href} className={cn("text-emerald hover:underline transition-colors", className)} {...props}>
      {children}
    </NextLink>
  );
}
