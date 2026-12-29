"use client";

/**
 * Offline foundation.
 *
 *  - Per-user SWR cache persisted to IndexedDB (`gesto-offline` → `kv`), so the
 *    last loaded data is available instantly and while offline.
 *  - A durable outbox (`outbox` store) for task mutations made while offline or
 *    when the network fails. Every queued mutation has a stable client mutation
 *    id, replayed through `X-Client-Mutation-Id` so retries are idempotent.
 *  - Conflicts / rejected mutations are reported instead of being hidden.
 *  - Nothing here ever claims data is "synced" while the outbox is non-empty.
 */

import * as React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SWRConfig, useSWRConfig } from "swr";
import { apiFetch, ApiError } from "./api";
import { useToast } from "@/components/ui/toast";

const DB_NAME = "gesto-offline";
const DB_VERSION = 1;
const KV_STORE = "kv";
const OUTBOX_STORE = "outbox";
const MAX_CACHED_KEYS = 200;
const MAX_ENTRY_CHARS = 600_000;

export interface OutboxItem {
  id: string;
  userId: string;
  method: string;
  path: string;
  body?: unknown;
  /** Human readable description shown in the sync queue UI. */
  label: string;
  createdAt: number;
  attempts: number;
}

export interface EnqueueInput {
  method: string;
  path: string;
  body?: unknown;
  label: string;
  /** Optional explicit mutation id (needed when the caller already tried online). */
  id?: string;
}

// ── IndexedDB helpers ────────────────────────────────────────────────────────

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available"));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV_STORE)) db.createObjectStore(KV_STORE);
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) db.createObjectStore(OUTBOX_STORE, { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
      req.onblocked = () => reject(new Error("IndexedDB blocked"));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
      }),
  );
}

function idbSet(store: string, key: string, value: unknown): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

function idbDel(store: string, key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbGetAll<T>(store: string): Promise<T[]> {
  return openDb().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve((req.result ?? []) as T[]);
        req.onerror = () => reject(req.error);
      }),
  );
}

const cacheKeyFor = (userId: string) => `swr:${userId}`;

async function readPersistedCache(userId: string): Promise<Array<[string, unknown]>> {
  try {
    const raw = await idbGet<Array<[string, unknown]>>(KV_STORE, cacheKeyFor(userId));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

async function writePersistedCache(userId: string, entries: Array<[string, unknown]>): Promise<void> {
  try {
    await idbSet(KV_STORE, cacheKeyFor(userId), entries);
  } catch {
    /* storage full or unavailable — caching is best-effort */
  }
}

function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// ── Context ──────────────────────────────────────────────────────────────────

interface OfflineContextValue {
  online: boolean;
  pending: OutboxItem[];
  pendingCount: number;
  flushing: boolean;
  /** Queue a mutation (or attempt it now when online). Returns "sent" | "queued". */
  sendOrQueue: (input: EnqueueInput) => Promise<"sent" | "queued">;
  enqueue: (input: EnqueueInput) => Promise<OutboxItem>;
  flush: () => Promise<void>;
  clearOutbox: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error("useOffline must be used inside <OfflineProvider>");
  return ctx;
}

const REVALIDATE_PREFIXES = [
  "/api/v1/tasks",
  "/api/v1/events",
  "/api/v1/habits",
  "/api/v1/goals",
  "/api/v1/notes",
  "/api/v1/mindmaps",
  "/api/v1/dashboard",
  "/api/v1/analytics",
  "/api/v1/calendar",
];

function isNetworkError(err: unknown): boolean {
  return !(err instanceof ApiError);
}

function isSwrCacheKey(value: unknown): boolean {
  // Skip non-serialisable entries (functions, promises, symbols).
  try {
    if (typeof value === "function" || typeof value === "symbol") return false;
    return true;
  } catch {
    return false;
  }
}

/** Inner component rendered inside <SWRConfig> so it can use `useSWRConfig`. */
function OfflineRuntime({
  userId,
  cacheMap,
  children,
}: {
  userId: string;
  cacheMap: Map<string, unknown>;
  children: React.ReactNode;
}) {
  const { mutate } = useSWRConfig();
  const { toast } = useToast();
  const [online, setOnline] = useState<boolean>(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pending, setPending] = useState<OutboxItem[]>([]);
  const [flushing, setFlushing] = useState(false);
  const flushingRef = useRef(false);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  const refreshOutbox = useCallback(async () => {
    try {
      const all = await idbGetAll<OutboxItem>(OUTBOX_STORE);
      setPending(
        all
          .filter((i) => i.userId === userIdRef.current)
          .sort((a, b) => a.createdAt - b.createdAt),
      );
    } catch {
      /* IndexedDB unavailable: outbox is in-memory only */
    }
  }, []);

  const enqueue = useCallback(
    async (input: EnqueueInput): Promise<OutboxItem> => {
      const item: OutboxItem = {
        id: input.id ?? newMutationId(),
        userId: userIdRef.current,
        method: input.method.toUpperCase(),
        path: input.path,
        body: input.body,
        label: input.label,
        createdAt: Date.now(),
        attempts: 0,
      };
      try {
        await idbSet(OUTBOX_STORE, item.id, item);
      } catch {
        /* ignore storage errors */
      }
      setPending((prev) => [...prev.filter((p) => p.id !== item.id), item].sort((a, b) => a.createdAt - b.createdAt));
      return item;
    },
    [],
  );

  const flush = useCallback(async () => {
    if (flushingRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    flushingRef.current = true;
    setFlushing(true);
    let revalidate = false;
    try {
      let all: OutboxItem[] = [];
      try {
        all = await idbGetAll<OutboxItem>(OUTBOX_STORE);
      } catch {
        all = [];
      }
      const mine = all.filter((i) => i.userId === userIdRef.current).sort((a, b) => a.createdAt - b.createdAt);
      for (const item of mine) {
        try {
          await apiFetch(item.path, {
            method: item.method,
            body: item.body,
            mutationId: item.id,
          });
          await idbDel(OUTBOX_STORE, item.id).catch(() => undefined);
          setPending((prev) => prev.filter((p) => p.id !== item.id));
          revalidate = true;
        } catch (err) {
          if (isNetworkError(err)) {
            // Still offline / server unreachable — keep the item and stop.
            break;
          }
          // The server rejected the change (conflict, validation, missing record).
          // Drop it so it cannot loop forever, and tell the user what happened.
          await idbDel(OUTBOX_STORE, item.id).catch(() => undefined);
          setPending((prev) => prev.filter((p) => p.id !== item.id));
          revalidate = true;
          const apiErr = err as ApiError;
          const conflict = apiErr.status === 409 || apiErr.code === "stale_write";
          toast({
            tone: conflict ? "info" : "error",
            title: conflict ? "Sync conflict" : "Queued change rejected",
            description: `${item.label}: ${apiErr.message}`,
          });
        }
      }
    } finally {
      flushingRef.current = false;
      setFlushing(false);
      if (revalidate) {
        try {
          await mutate(
            (k) => typeof k === "string" && REVALIDATE_PREFIXES.some((p) => k.startsWith(p)),
            undefined,
            { revalidate: true },
          );
        } catch {
          /* ignore */
        }
      }
    }
  }, [mutate, toast]);

  const sendOrQueue = useCallback(
    async (input: EnqueueInput): Promise<"sent" | "queued"> => {
      if (!onlineRef.current) {
        await enqueue(input);
        return "queued";
      }
      const id = input.id ?? newMutationId();
      try {
        await apiFetch(input.path, { method: input.method, body: input.body, mutationId: id });
        return "sent";
      } catch (err) {
        if (isNetworkError(err)) {
          await enqueue({ ...input, id });
          return "queued";
        }
        throw err;
      }
    },
    [enqueue],
  );

  const clearOutbox = useCallback(async () => {
    try {
      const all = await idbGetAll<OutboxItem>(OUTBOX_STORE);
      await Promise.all(all.filter((i) => i.userId === userIdRef.current).map((i) => idbDel(OUTBOX_STORE, i.id)));
    } catch {
      /* ignore */
    }
    setPending([]);
  }, []);

  // Online/offline listeners.
  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      toast({ tone: "success", title: "Back online", description: "Syncing queued changes…" });
      void flush();
    };
    const onOffline = () => {
      setOnline(false);
      toast({ tone: "info", title: "You're offline", description: "Changes will be queued and synced when you reconnect.", duration: 5000 });
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flush, toast]);

  // Initial load of the outbox + flush anything left from a previous session.
  useEffect(() => {
    void refreshOutbox().then(() => {
      if (typeof navigator === "undefined" || navigator.onLine) void flush();
    });
  }, [flush, refreshOutbox]);

  // Persist the SWR cache to IndexedDB (throttled) so reloads/offline start warm.
  useEffect(() => {
    let stopped = false;
    const persist = () => {
      if (stopped) return;
      try {
        const entries: Array<[string, unknown]> = [];
        let count = 0;
        for (const k of cacheMap.keys()) {
          if (count >= MAX_CACHED_KEYS) break;
          const v = cacheMap.get(k) as { data?: unknown; error?: unknown } | undefined;
          if (!v || v.error !== undefined) continue;
          if (!isSwrCacheKey(v.data)) continue;
          // Strip the `error` slot (undefined) before persisting.
          const slim = { data: v.data };
          try {
            if (JSON.stringify(slim).length > MAX_ENTRY_CHARS) continue;
          } catch {
            continue;
          }
          entries.push([k, slim]);
          count++;
        }
        void writePersistedCache(userIdRef.current, entries);
      } catch {
        /* ignore */
      }
    };
    const interval = window.setInterval(persist, 3000);
    const onHide = () => {
      if (document.visibilityState === "hidden") persist();
    };
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [cacheMap]);

  const value = useMemo<OfflineContextValue>(
    () => ({
      online,
      pending,
      pendingCount: pending.length,
      flushing,
      sendOrQueue,
      enqueue,
      flush,
      clearOutbox,
    }),
    [online, pending, flushing, sendOrQueue, enqueue, flush, clearOutbox],
  );

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

/**
 * Wraps the app: hydrates the per-user SWR cache from IndexedDB, then mounts
 * SWR with that cache and runs the outbox.
 */
export function OfflineProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  // Recreate the cache when the user changes (logout → another account).
  const cacheRef = useRef<{ userId: string; map: Map<string, unknown> } | null>(null);
  if (!cacheRef.current || cacheRef.current.userId !== userId) {
    cacheRef.current = { userId, map: new Map<string, unknown>() };
  }
  const cacheMap = cacheRef.current.map;
  const [hydratedFor, setHydratedFor] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHydratedFor(null);
    void readPersistedCache(userId).then((entries) => {
      if (cancelled) return;
      for (const [k, v] of entries) {
        if (!cacheMap.has(k)) cacheMap.set(k, v);
      }
      setHydratedFor(userId);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, cacheMap]);

  if (hydratedFor !== userId) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-obsidian text-sm text-fg-muted">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald/20 border-t-emerald" aria-hidden="true" />
        <span role="status">Preparing your workspace…</span>
      </div>
    );
  }

  return (
    <SWRConfig value={{ provider: () => cacheMap as never, shouldRetryOnError: true }}>
      <OfflineRuntime userId={userId} cacheMap={cacheMap}>
        {children}
      </OfflineRuntime>
    </SWRConfig>
  );
}
