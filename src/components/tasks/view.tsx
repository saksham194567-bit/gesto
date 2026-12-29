"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  Check,
  CheckSquare,
  CloudOff,
  Filter,
  Pencil,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useGoals, useTasks } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useOffline } from "@/lib/client/offline";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui/page";
import { cn, firstFieldErrors, newMutationId } from "@/lib/client/cn";
import {
  PRIORITIES,
  PRIORITY_META,
  TASK_RECURRENCES,
  TASK_RECURRENCE_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  TASK_CATEGORY_SUGGESTIONS,
  type Priority,
  type TaskRecurrence,
  type TaskStatus,
} from "@/lib/domain/constants";
import { todayKey } from "@/lib/domain/dates";
import { taskCreateSchema, taskUpdateSchema } from "@/lib/validation/schemas";
import type { GoalDTO, TaskDTO } from "@/lib/types";

const SORTS: { value: string; label: string }[] = [
  { value: "due", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "created", label: "Newest first" },
  { value: "updated", label: "Recently updated" },
  { value: "title", label: "Title A–Z" },
];

interface Filters {
  status: string;
  priority: string;
  category: string;
  goalId: string;
  sort: string;
}

const DEFAULT_FILTERS: Filters = { status: "all", priority: "all", category: "all", goalId: "all", sort: "due" };

function priorityTone(p: Priority): "rose" | "amber" | "sky" | "neutral" {
  return p === "urgent" ? "rose" : p === "high" ? "amber" : p === "medium" ? "sky" : "neutral";
}

function statusTone(s: TaskStatus): "emerald" | "sky" | "neutral" {
  return s === "done" ? "emerald" : s === "in_progress" ? "sky" : "neutral";
}

export function TasksView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const offline = useOffline();

  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TaskDTO | null>(null);
  const [deleting, setDeleting] = useState<TaskDTO | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [today] = useState(() => todayKey(Intl.DateTimeFormat().resolvedOptions().timeZone));

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const query = useMemo(
    () => ({
      status: filters.status === "all" ? undefined : filters.status,
      priority: filters.priority === "all" ? undefined : filters.priority,
      category: filters.category === "all" ? undefined : filters.category,
      goalId: filters.goalId === "all" ? undefined : filters.goalId,
      q: debouncedQ || undefined,
      sort: filters.sort,
    }),
    [filters, debouncedQ],
  );

  const { data, error, isLoading, mutate } = useTasks(query);
  const { data: goalsData } = useGoals();
  const goals = useMemo(() => goalsData?.goals ?? [], [goalsData]);

  const revalidateAll = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/tasks") ||
            k.startsWith("/api/v1/goals") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/analytics")),
      ),
    ]);
  }, [mutate, globalMutate]);

  // Deep links: ?new=1 opens create, ?task=<id> opens that task for editing.
  const newParam = searchParams.get("new");
  const taskParam = searchParams.get("task");
  useEffect(() => {
    if (newParam === "1") {
      setEditing(null);
      setFormOpen(true);
      router.replace("/app/tasks", { scroll: false });
    }
  }, [newParam, router]);
  useEffect(() => {
    if (!taskParam) return;
    let cancelled = false;
    (async () => {
      try {
        const task = await apiFetch<TaskDTO>(`/api/v1/tasks/${taskParam}`);
        if (cancelled) return;
        setEditing(task);
        setFormOpen(true);
      } catch {
        if (!cancelled) toast({ tone: "error", title: "Task not found", description: "It may have been deleted." });
      } finally {
        if (!cancelled) router.replace("/app/tasks", { scroll: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [taskParam, router, toast]);

  // Apply queued offline mutations on top of the fetched list so changes are
  // visible immediately and survive reloads — without claiming they are synced.
  const pendingIds = useMemo(() => new Set(offline.pending.map((p) => p.id)), [offline.pending]);

  const tasks = useMemo<TaskDTO[]>(() => {
    const base = data?.tasks ?? [];
    if (offline.pending.length === 0) return base;
    const goalTitle = new Map(goals.map((g) => [g.id, g.title]));
    let list = base.map((t) => ({ ...t }));
    for (const item of offline.pending) {
      const path = item.path.split("?")[0];
      const matchOne = path.match(/^\/api\/v1\/tasks\/([^/]+)(?:\/(complete|reopen))?$/);
      if (item.method === "POST" && path === "/api/v1/tasks") {
        const body = (item.body ?? {}) as Partial<TaskDTO> & { id?: string };
        if (body.id && !list.some((t) => t.id === body.id)) {
          list = [
            {
              id: body.id,
              title: body.title ?? "Untitled task",
              description: body.description ?? "",
              status: body.status ?? "todo",
              priority: body.priority ?? "medium",
              dueDate: body.dueDate ?? null,
              dueTime: body.dueTime ?? null,
              category: body.category ?? null,
              goalId: body.goalId ?? null,
              goalTitle: body.goalId ? goalTitle.get(body.goalId) ?? null : null,
              recurrence: body.recurrence ?? null,
              completedAt: null,
              createdAt: item.createdAt,
              updatedAt: item.createdAt,
            },
            ...list,
          ];
        }
        continue;
      }
      if (!matchOne) continue;
      const id = matchOne[1];
      const action = matchOne[2];
      if (action === "complete") {
        list = list.map((t) => (t.id === id ? { ...t, status: "done" as TaskStatus, completedAt: item.createdAt } : t));
      } else if (action === "reopen") {
        list = list.map((t) => (t.id === id ? { ...t, status: "todo" as TaskStatus, completedAt: null } : t));
      } else if (item.method === "PATCH") {
        const body = (item.body ?? {}) as Partial<TaskDTO>;
        list = list.map((t) =>
          t.id === id
            ? {
                ...t,
                ...body,
                goalTitle:
                  body.goalId === undefined ? t.goalTitle : body.goalId ? goalTitle.get(body.goalId) ?? null : null,
                updatedAt: item.createdAt,
              }
            : t,
        );
      } else if (item.method === "DELETE") {
        list = list.filter((t) => t.id !== id);
      }
    }
    return list;
  }, [data, offline.pending, goals]);

  // Keep selection limited to tasks that are still visible.
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(tasks.map((t) => t.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [tasks]);

  const categories = data?.categories ?? [];
  const overdueCount = tasks.filter((t) => t.status !== "done" && t.dueDate !== null && t.dueDate < today).length;
  const activeFilterCount =
    (filters.status !== "all" ? 1 : 0) +
    (filters.priority !== "all" ? 1 : 0) +
    (filters.category !== "all" ? 1 : 0) +
    (filters.goalId !== "all" ? 1 : 0) +
    (debouncedQ ? 1 : 0);

  const allSelected = tasks.length > 0 && tasks.every((t) => selected.has(t.id));

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(tasks.map((t) => t.id)));
  };

  const toastIfQueued = (result: "sent" | "queued", label: string) => {
    if (result === "queued") {
      toast({ tone: "info", title: "Saved offline", description: `${label} will sync when you're back online.` });
    }
  };

  const handleToggleComplete = async (task: TaskDTO) => {
    if (busyRowId) return;
    setBusyRowId(task.id);
    try {
      const completing = task.status !== "done";
      const result = await offline.sendOrQueue({
        method: "POST",
        path: `/api/v1/tasks/${task.id}/${completing ? "complete" : "reopen"}`,
        body: {},
        label: `${completing ? "Complete" : "Reopen"} “${task.title}”`,
      });
      toastIfQueued(result, `“${task.title}”`);
      if (result === "sent" && completing) {
        toast({ tone: "success", title: "Task completed", description: task.title });
      }
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update task",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const result = await offline.sendOrQueue({
        method: "DELETE",
        path: `/api/v1/tasks/${deleting.id}`,
        label: `Delete “${deleting.title}”`,
      });
      toastIfQueued(result, `Deleting “${deleting.title}”`);
      if (result === "sent") toast({ tone: "success", title: "Task deleted", description: deleting.title });
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(deleting.id);
        return next;
      });
      setDeleting(null);
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete task",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleBulk = async (action: "complete" | "reopen" | "delete") => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const result = await offline.sendOrQueue({
        method: "POST",
        path: "/api/v1/tasks/bulk",
        body: { ids, action },
        label: `Bulk ${action} (${ids.length} tasks)`,
      });
      toastIfQueued(result, `Bulk ${action}`);
      if (result === "sent") {
        const verb = action === "complete" ? "completed" : action === "reopen" ? "reopened" : "deleted";
        toast({ tone: "success", title: `${ids.length} ${ids.length === 1 ? "task" : "tasks"} ${verb}` });
      }
      setSelected(new Set());
      setBulkDeleteOpen(false);
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Bulk action failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Plan"
        title="Tasks"
        description="Capture what matters, give it a date, and finish it with intent."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New task
          </Button>
        }
      />

      {!offline.online || offline.pendingCount > 0 ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-sky/25 bg-sky/5 px-4 py-2.5 text-xs text-sky">
          <CloudOff className="h-4 w-4" aria-hidden="true" />
          {!offline.online ? "You're offline. " : ""}
          {offline.pendingCount > 0
            ? `${offline.pendingCount} queued ${offline.pendingCount === 1 ? "change" : "changes"} waiting to sync.`
            : "Changes are saved on this device until you reconnect."}
          {offline.pendingCount > 0 && offline.online ? (
            <button
              type="button"
              onClick={() => void offline.flush()}
              disabled={offline.flushing}
              className="ml-auto inline-flex items-center gap-1 rounded-md border border-sky/30 px-2 py-1 font-medium hover:bg-sky/10 disabled:opacity-50"
            >
              <RotateCcw className={cn("h-3 w-3", offline.flushing && "animate-spin")} aria-hidden="true" />
              {offline.flushing ? "Syncing…" : "Sync now"}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Filters */}
      <Card padding="sm" className="mb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search tasks…"
              aria-label="Search tasks"
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap">
            <Select
              aria-label="Filter by status"
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              className="h-9 text-xs"
            >
              <option value="all">All statuses</option>
              <option value="open">Open (not done)</option>
              <option value="todo">To do</option>
              <option value="in_progress">In progress</option>
              <option value="done">Done</option>
            </Select>
            <Select
              aria-label="Filter by priority"
              value={filters.priority}
              onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}
              className="h-9 text-xs"
            >
              <option value="all">All priorities</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by category"
              value={filters.category}
              onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
              className="h-9 text-xs"
            >
              <option value="all">All categories</option>
              <option value="__none__">Uncategorised</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by goal"
              value={filters.goalId}
              onChange={(e) => setFilters((f) => ({ ...f, goalId: e.target.value }))}
              className="h-9 text-xs"
            >
              <option value="all">All goals</option>
              <option value="__any__">Linked to a goal</option>
              <option value="__none__">Not linked</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Sort tasks"
              value={filters.sort}
              onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}
              className="h-9 text-xs"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  Sort: {s.label}
                </option>
              ))}
            </Select>
            {activeFilterCount > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setSearchInput("");
                  setDebouncedQ("");
                }}
                className="h-9 text-xs text-fg-muted"
              >
                <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Clear ({activeFilterCount})
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Summary + bulk bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
          <span>
            {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
            {activeFilterCount > 0 ? " match your filters" : ""}
          </span>
          {overdueCount > 0 ? <Badge tone="rose">{overdueCount} overdue</Badge> : null}
          {debouncedQ ? <Badge tone="emerald">Search: “{debouncedQ}”</Badge> : null}
        </div>
        {selected.size > 0 ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald/25 bg-emerald/5 px-3 py-2">
            <span className="text-xs font-medium text-emerald">{selected.size} selected</span>
            <Button size="sm" variant="outline" onClick={() => void handleBulk("complete")} disabled={busy}>
              <Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Complete
            </Button>
            <Button size="sm" variant="outline" onClick={() => void handleBulk("reopen")} disabled={busy}>
              Reopen
            </Button>
            <Button size="sm" variant="danger" onClick={() => setBulkDeleteOpen(true)} disabled={busy}>
              <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={busy}>
              Clear
            </Button>
          </div>
        ) : null}
      </div>

      {isLoading && !data ? (
        <LoadingState label="Loading tasks…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load tasks" message={error.message} onRetry={() => void mutate()} />
      ) : tasks.length === 0 ? (
        activeFilterCount > 0 ? (
          <EmptyState
            icon={<Filter className="h-5 w-5" />}
            title="No tasks match these filters"
            description="Try a different search term or clear the filters to see everything."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setFilters(DEFAULT_FILTERS);
                  setSearchInput("");
                  setDebouncedQ("");
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<CheckSquare className="h-5 w-5" />}
            title="No tasks yet"
            description="Add your first task with a title, due date and priority. It will show up on your dashboard focus list."
            action={
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create a task
              </Button>
            }
          />
        )
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-border bg-elevated/40 px-4 py-2.5">
            <input
              type="checkbox"
              aria-label="Select all visible tasks"
              checked={allSelected}
              onChange={toggleSelectAll}
              className="h-4 w-4 rounded border-border bg-surface accent-[var(--color-emerald)]"
            />
            <span className="text-xs font-medium uppercase tracking-wider text-fg-muted">Task</span>
            <span className="ml-auto hidden text-xs font-medium uppercase tracking-wider text-fg-muted sm:block">
              Due / status
            </span>
          </div>
          <ul className="divide-y divide-border/70">
            {tasks.map((t) => {
              const done = t.status === "done";
              const overdue = !done && t.dueDate !== null && t.dueDate < today;
              const pending = pendingIds.size > 0 && [...pendingIds].some((id) => offline.pending.some((p) => p.id === id && p.path.includes(t.id)));
              return (
                <li
                  key={t.id}
                  className={cn(
                    "group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-elevated/30",
                    selected.has(t.id) && "bg-emerald/[0.04]",
                  )}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${t.title}`}
                    checked={selected.has(t.id)}
                    onChange={() => toggleSelect(t.id)}
                    className="mt-1 h-4 w-4 shrink-0 rounded border-border bg-surface accent-[var(--color-emerald)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleToggleComplete(t)}
                    disabled={busyRowId === t.id}
                    aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
                    aria-pressed={done}
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                      done
                        ? "border-emerald bg-emerald text-obsidian"
                        : "border-border text-transparent hover:border-emerald hover:bg-emerald/10",
                    )}
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(t);
                        setFormOpen(true);
                      }}
                      className="block w-full text-left"
                    >
                      <span
                        className={cn(
                          "block break-words text-sm font-medium",
                          done ? "text-fg-muted line-through" : "text-text",
                        )}
                      >
                        {t.title}
                      </span>
                    </button>
                    {t.description ? (
                      <p className="mt-0.5 line-clamp-2 break-words text-xs text-fg-muted">{t.description}</p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={statusTone(t.status)}>{TASK_STATUS_LABEL[t.status]}</Badge>
                      <Badge tone={priorityTone(t.priority)}>{PRIORITY_META[t.priority].label}</Badge>
                      {t.category ? <Badge>{t.category}</Badge> : null}
                      {t.goalTitle ? <Badge tone="mint">Goal: {t.goalTitle}</Badge> : null}
                      {t.recurrence ? (
                        <Badge tone="violet">
                          <Repeat className="h-3 w-3" aria-hidden="true" />
                          {TASK_RECURRENCE_LABEL[t.recurrence]}
                        </Badge>
                      ) : null}
                      {pending ? (
                        <Badge tone="sky">
                          <CloudOff className="h-3 w-3" aria-hidden="true" /> Queued
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <div className="text-right text-xs">
                      {t.dueDate ? (
                        <span className={cn("block font-medium", overdue ? "text-rose" : "text-secondary")}>
                          {overdue ? "Overdue · " : ""}
                          {t.dueDate}
                        </span>
                      ) : (
                        <span className="block text-fg-subtle">No due date</span>
                      )}
                      {t.dueTime ? <span className="block text-fg-muted">{t.dueTime}</span> : null}
                    </div>
                    <div className="flex items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(t);
                          setFormOpen(true);
                        }}
                        aria-label={`Edit ${t.title}`}
                        className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-emerald"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(t)}
                        aria-label={`Delete ${t.title}`}
                        className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-rose/10 hover:text-rose"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <TaskFormModal
        open={formOpen}
        task={editing}
        goals={goals}
        categories={categories}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={async (msg) => {
          setFormOpen(false);
          setEditing(null);
          toast({ tone: "success", title: msg });
          await revalidateAll();
        }}
        onQueued={async (msg) => {
          setFormOpen(false);
          setEditing(null);
          toast({ tone: "info", title: "Saved offline", description: `${msg} will sync when you're back online.` });
          await revalidateAll();
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this task?"
        description={
          deleting
            ? `“${deleting.title}” will be permanently deleted. Completed history for this task will be removed too. This can't be undone.`
            : ""
        }
        confirmLabel="Delete task"
        busy={busy}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={() => void handleDelete()}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Delete ${selected.size} ${selected.size === 1 ? "task" : "tasks"}?`}
        description="The selected tasks will be permanently deleted. This can't be undone."
        confirmLabel={`Delete ${selected.size}`}
        busy={busy}
        onClose={() => {
          if (!busy) setBulkDeleteOpen(false);
        }}
        onConfirm={() => void handleBulk("delete")}
      />
    </div>
  );
}

// ── Task create/edit modal ───────────────────────────────────────────────────

interface TaskFormState {
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string;
  dueTime: string;
  category: string;
  goalId: string;
  recurrence: string;
}

function emptyForm(): TaskFormState {
  return {
    title: "",
    description: "",
    status: "todo",
    priority: "medium",
    dueDate: "",
    dueTime: "",
    category: "",
    goalId: "",
    recurrence: "",
  };
}

function formFromTask(t: TaskDTO): TaskFormState {
  return {
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate ?? "",
    dueTime: t.dueTime ?? "",
    category: t.category ?? "",
    goalId: t.goalId ?? "",
    recurrence: t.recurrence ?? "",
  };
}

function TaskFormModal({
  open,
  task,
  goals,
  categories,
  onClose,
  onSaved,
  onQueued,
}: {
  open: boolean;
  task: TaskDTO | null;
  goals: GoalDTO[];
  categories: string[];
  onClose: () => void;
  onSaved: (message: string) => void | Promise<void>;
  onQueued: (message: string) => void | Promise<void>;
}) {
  const offline = useOffline();
  const { toast } = useToast();
  const [form, setForm] = useState<TaskFormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(task ? formFromTask(task) : emptyForm());
    setErrors({});
    setFormError(null);
    setConflict(false);
    setSaving(false);
  }, [open, task]);

  const set = <K extends keyof TaskFormState>(key: K, value: TaskFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!(key in e)) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  const reloadLatest = async () => {
    if (!task) return;
    try {
      const fresh = await apiFetch<TaskDTO>(`/api/v1/tasks/${task.id}`);
      setForm(formFromTask(fresh));
      setConflict(false);
      setErrors({});
      setFormError(null);
      toast({
        tone: "info",
        title: "Loaded the latest version",
        description: "Review your changes and save again.",
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not reload this task.");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setConflict(false);

    const payload = {
      title: form.title,
      description: form.description.trim(),
      status: form.status,
      priority: form.priority,
      dueDate: form.dueDate ? form.dueDate : null,
      dueTime: form.dueDate && form.dueTime ? form.dueTime : null,
      category: form.category.trim() ? form.category.trim() : null,
      goalId: form.goalId ? form.goalId : null,
      recurrence: form.recurrence ? (form.recurrence as TaskRecurrence) : null,
    };

    if (task) {
      const parsed = taskUpdateSchema.safeParse({ ...payload, baseUpdatedAt: task.updatedAt });
      if (!parsed.success) {
        setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
        return;
      }
    } else {
      const parsed = taskCreateSchema.safeParse(payload);
      if (!parsed.success) {
        setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
        return;
      }
    }

    setSaving(true);
    try {
      // Offline creates use a client-generated id so later offline edits target the same task.
      const id = task ? task.id : newMutationId();
      const result = await offline.sendOrQueue({
        method: task ? "PATCH" : "POST",
        path: task ? `/api/v1/tasks/${task.id}` : "/api/v1/tasks",
        body: task ? { ...payload, baseUpdatedAt: task.updatedAt } : { ...payload, id },
        label: `${task ? "Update" : "Create"} “${payload.title.trim() || "task"}”`,
      });
      if (result === "queued") {
        await onQueued(`“${payload.title.trim()}”`);
      } else {
        await onSaved(task ? "Task updated" : "Task created");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "stale_write" || err.status === 409) {
          setConflict(true);
          setFormError(err.message);
        } else {
          setFormError(err.message);
        }
        if (err.fieldErrors) setErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title={task ? "Edit task" : "New task"}
      description={task ? "Changes are checked against the latest saved version." : "Give your task a clear next action."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" disabled={saving}>
            {saving ? "Saving…" : task ? "Save changes" : "Create task"}
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            <p>{formError}</p>
            {conflict ? (
              <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void reloadLatest()}>
                Load latest version
              </Button>
            ) : null}
          </div>
        ) : null}

        <Field label="Title" htmlFor="task-title" error={errors.title}>
          <Input
            id="task-title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Draft the quarterly plan"
            maxLength={200}
            error={Boolean(errors.title)}
            data-autofocus
          />
        </Field>

        <Field label="Description" htmlFor="task-description" error={errors.description}>
          <Textarea
            id="task-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Optional details, links or notes…"
            rows={3}
            maxLength={5000}
            error={Boolean(errors.description)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status" htmlFor="task-status" error={errors.status}>
            <Select id="task-status" value={form.status} onChange={(e) => set("status", e.target.value as TaskStatus)}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="task-priority" error={errors.priority}>
            <Select id="task-priority" value={form.priority} onChange={(e) => set("priority", e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Due date" htmlFor="task-due-date" error={errors.dueDate}>
            <Input
              id="task-due-date"
              type="date"
              value={form.dueDate}
              onChange={(e) => set("dueDate", e.target.value)}
              error={Boolean(errors.dueDate)}
            />
          </Field>
          <Field
            label="Due time"
            htmlFor="task-due-time"
            error={errors.dueTime}
            hint={form.dueDate ? "Optional" : "Add a due date first"}
          >
            <Input
              id="task-due-time"
              type="time"
              value={form.dueTime}
              onChange={(e) => set("dueTime", e.target.value)}
              disabled={!form.dueDate}
              error={Boolean(errors.dueTime)}
            />
          </Field>
          <Field label="Category" htmlFor="task-category" error={errors.category}>
            <Input
              id="task-category"
              list="task-category-options"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
              placeholder="e.g. Work"
              maxLength={40}
              error={Boolean(errors.category)}
            />
            <datalist id="task-category-options">
              {[...new Set([...categories, ...TASK_CATEGORY_SUGGESTIONS])].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Linked goal" htmlFor="task-goal" error={errors.goalId}>
            <Select id="task-goal" value={form.goalId} onChange={(e) => set("goalId", e.target.value)}>
              <option value="">No goal</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Repeat"
            htmlFor="task-recurrence"
            error={errors.recurrence}
            hint="Completing a repeating task schedules the next occurrence."
            className="sm:col-span-2"
          >
            <Select id="task-recurrence" value={form.recurrence} onChange={(e) => set("recurrence", e.target.value)}>
              <option value="">Does not repeat</option>
              {TASK_RECURRENCES.map((r) => (
                <option key={r} value={r}>
                  {TASK_RECURRENCE_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}
