"use client";

import useSWR from "swr";
import type { Fetcher, SWRConfiguration, SWRResponse } from "swr";
import { useSWRConfig } from "swr";
import { useEffect, useState } from "react";
import { apiFetch, type ApiError } from "./api";

/** SWR fetcher that delegates to apiFetch (throws ApiError on non-ok). */
export const fetcher: Fetcher<unknown, string> = (input: string) =>
  apiFetch(input);

/** SWR cache key builder. Keys are the API path plus an optional query string. */
export function key(
  path: string,
  params?: Record<string, string | number | boolean | null | undefined>,
): string {
  if (!params) return path;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") continue;
    search.append(k, String(v));
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

/** Online/offline status derived from navigator.onLine. */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/**
 * Thin wrapper around useSWR. Consumers should check `error instanceof ApiError`.
 */
export function useSWRTyped<T = unknown>(
  k: string | null,
  opts?: SWRConfiguration<T, ApiError>,
): SWRResponse<T, ApiError> {
  const config: SWRConfiguration<T, ApiError> = {
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    dedupingInterval: 2000,
    errorRetryCount: 3,
    errorRetryInterval: 2000,
    ...opts,
  };
  return useSWR<T, ApiError>(
    k,
    fetcher as unknown as Fetcher<T, string>,
    config,
  ) as SWRResponse<T, ApiError>;
}

/** Re-export for convenience. */
export { useSWRConfig, useSWR };
