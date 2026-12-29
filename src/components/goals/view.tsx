"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  CalendarDays,
  Check,
  CheckCircle2,
  Circle,
  Flag,
  Link2,
  Minus,
  Pencil,
  Plus,
  Search,
  Target,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { useGoal, useGoals } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, ProgressBar } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import {
  GOAL_CATEGORY_SUGGESTIONS,
  GOAL_MODES,
  GOAL_STATUSES,
  GOAL_STATUS_LABEL,
  type GoalMode,
  type GoalStatus,
} from "@/lib/domain/goals";
import { formatInstantDate, todayKey, type DateFormat } from "@/lib/domain/dates";
import { goalCreateSchema, goalUpdateSchema, milestoneCreateSchema } from "@/lib/validation/schemas";
import type { GoalDTO, MilestoneDTO } from "@/lib/types";
import { useMe } from "@/lib/client/hooks";

const SORTS: { value: string; label: string }[] = [
  { value: "updated", label: "Recently updated" },
  { value: "created", label: "Newest first" },
  { value: "progress", label: "Progress: high to low" },
  { value: "progress_asc", label: "Progress: low to high" },
  { value: "target", label: "Target date" },
  { value: "title", label: "Title A–Z" },
];

function statusTone(s: GoalStatus): "emerald" | "amber" | "sky" | "neutral" {
  return s === "completed" ? "emerald" : s === "active" ? "sky" : s === "paused" ? "amber" : "neutral";
}

export function GoalsView() {
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data: meData } = useMe();
  const dateFormat: DateFormat = meData?.user.preferences.dateFormat ?? "us";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [status, setStatus] = useState("all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("updated");

  const [detailId, setDetailId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GoalDTO | null>(null);
  const [deleting, setDeleting] = useState<GoalDTO | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const query = useMemo(
    () => ({
      status: status === "all" ? undefined : status,
      category: category === "all" ? undefined : category,
      q: debouncedQ || undefined,
      sort,
    }),
    [status, category, debouncedQ, sort],
  );

  const { data, error, isLoading, mutate } = useGoals(query);
  const goals = data?.goals ?? [];
  const categories = data?.categories ?? [];

  const revalidateAll = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/goals") ||
            k.startsWith("/api/v1/tasks") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/analytics") ||
            k.startsWith("/api/v1/search")),
      ),
    ]);
  }, [mutate, globalMutate]);

  // Deep links: ?new=1 opens create, ?goal=<id> opens the goal detail.
  const newParam = searchParams.get("new");
  const goalParam = searchParams.get("goal");
  useEffect(() => {
    if (newParam === "1") {
      setEditing(null);
      setFormOpen(true);
    }
  }, [newParam]);
  useEffect(() => {
    if (goalParam) setDetailId(goalParam);
  }, [goalParam]);

  const activeFilterCount =
    (status !== "all" ? 1 : 0) + (category !== "all" ? 1 : 0) + (debouncedQ ? 1 : 0);

  const clearFilters = () => {
    setStatus("all");
    setCategory("all");
    setSearchInput("");
    setDebouncedQ("");
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/goals/${deleting.id}`, { method: "DELETE" });
      toast({ tone: "success", title: "Goal deleted", description: deleting.title });
      setDeleting(null);
      if (detailId === deleting.id) setDetailId(null);
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete goal",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Direction"
        title="Goals"
        description="Define the outcomes that matter, break them into milestones or measurable progress, and link the tasks that move them forward."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New goal
          </Button>
        }
      />

      <Card padding="sm" className="mb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
            <Input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search goals…"
              aria-label="Search goals"
              className="pl-9"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:flex-wrap">
            <Select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="all">All statuses</option>
              {GOAL_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {GOAL_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filter by category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-9 text-xs"
            >
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Sort goals"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="h-9 text-xs"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  Sort: {s.label}
                </option>
              ))}
            </Select>
            {activeFilterCount > 0 ? (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 text-xs text-fg-muted">
                <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Clear ({activeFilterCount})
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {isLoading && !data ? (
        <LoadingState label="Loading goals…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load goals" message={error.message} onRetry={() => void mutate()} />
      ) : goals.length === 0 ? (
        activeFilterCount > 0 ? (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title="No goals match these filters"
            description="Try a different search or clear the filters to see all of your goals."
            action={
              <Button variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<Target className="h-5 w-5" />}
            title="Set your first goal"
            description="Goals turn intentions into outcomes. Track them with milestones or a measurable target, then link tasks to show real progress."
            action={
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create a goal
              </Button>
            }
          />
        )
      ) : (
        <>
          <p className="mb-3 text-xs text-fg-muted">
            {goals.length} {goals.length === 1 ? "goal" : "goals"}
            {activeFilterCount > 0 ? " matching your filters" : ""} · progress is calculated from milestones or metric values, never typed in as a percentage.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {goals.map((g) => (
              <GoalCard
                key={g.id}
                goal={g}
                dateFormat={dateFormat}
                onOpen={() => setDetailId(g.id)}
                onEdit={() => {
                  setEditing(g);
                  setFormOpen(true);
                }}
                onDelete={() => setDeleting(g)}
              />
            ))}
          </div>
        </>
      )}

      {detailId ? (
        <GoalDetailModal
          goalId={detailId}
          dateFormat={dateFormat}
          onClose={() => setDetailId(null)}
          onEdit={(g) => {
            setDetailId(null);
            setEditing(g);
            setFormOpen(true);
          }}
          onDelete={(g) => {
            setDetailId(null);
            setDeleting(g);
          }}
          onChanged={() => void revalidateAll()}
        />
      ) : null}

      <GoalFormModal
        open={formOpen}
        goal={editing}
        categories={categories}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={async (message) => {
          setFormOpen(false);
          setEditing(null);
          toast({ tone: "success", title: message });
          await revalidateAll();
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this goal?"
        description={
          deleting
            ? `“${deleting.title}”, its ${deleting.milestones.length} ${deleting.milestones.length === 1 ? "milestone" : "milestones"} and its progress history will be permanently deleted. Linked tasks are kept and simply unlinked. This can't be undone.`
            : ""
        }
        confirmLabel="Delete goal"
        busy={busy}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

// ── Card ─────────────────────────────────────────────────────────────────────

function GoalCard({
  goal,
  dateFormat,
  onOpen,
  onEdit,
  onDelete,
}: {
  goal: GoalDTO;
  dateFormat: DateFormat;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const targetPassed = goal.targetDate !== null && goal.status === "active" && goal.targetDate < new Date().toISOString().slice(0, 10);
  return (
    <Card padding="none" className="group flex flex-col overflow-hidden transition-colors hover:border-emerald/30">
      <div className="flex items-start gap-3 px-5 pt-4">
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={statusTone(goal.status)}>{GOAL_STATUS_LABEL[goal.status]}</Badge>
            <Badge>{goal.category}</Badge>
            <Badge tone={goal.progressMode === "metric" ? "mint" : "violet"}>
              {goal.progressMode === "metric" ? (
                <>
                  <TrendingUp className="h-3 w-3" aria-hidden="true" /> Measurable
                </>
              ) : (
                <>
                  <Flag className="h-3 w-3" aria-hidden="true" /> Milestones
                </>
              )}
            </Badge>
          </div>
          <h3 className="mt-2 break-words font-manrope text-base font-semibold text-text group-hover:text-emerald">
            {goal.title}
          </h3>
          {goal.description ? (
            <p className="mt-1 line-clamp-2 break-words text-xs text-fg-muted">{goal.description}</p>
          ) : null}
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${goal.title}`}
            className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-emerald"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${goal.title}`}
            className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-rose/10 hover:text-rose"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <button type="button" onClick={onOpen} className="mt-4 block px-5 text-left">
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-xs text-fg-muted">{goal.progress.detail}</span>
          <span className="font-manrope text-lg font-bold leading-none text-emerald">{goal.progress.percent}%</span>
        </div>
        <ProgressBar value={goal.progress.percent} label={`${goal.title} progress`} />
      </button>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 px-5 py-3 text-[11px] text-fg-muted">
        {goal.targetDate ? (
          <span className={cn("inline-flex items-center gap-1", targetPassed && "text-rose")}>
            <CalendarDays className="h-3 w-3" aria-hidden="true" />
            {targetPassed ? "Past target · " : "Target · "}
            {formatInstantDate(new Date(`${goal.targetDate}T12:00:00Z`).getTime(), "UTC", dateFormat)}
          </span>
        ) : (
          <span>No target date</span>
        )}
        {goal.progressMode === "milestones" ? (
          <span>
            {goal.progress.completedMilestones}/{goal.progress.totalMilestones} milestones done
          </span>
        ) : null}
        <span className="inline-flex items-center gap-1">
          <Link2 className="h-3 w-3" aria-hidden="true" />
          {goal.linkedTasks.total === 0
            ? "No linked tasks"
            : `${goal.linkedTasks.done}/${goal.linkedTasks.total} linked tasks done`}
        </span>
        {goal.completedAt ? (
          <span className="ml-auto text-emerald">Completed {new Date(goal.completedAt).toLocaleDateString()}</span>
        ) : null}
      </div>
    </Card>
  );
}

// ── Detail modal ─────────────────────────────────────────────────────────────

function GoalDetailModal({
  goalId,
  dateFormat,
  onClose,
  onEdit,
  onDelete,
  onChanged,
}: {
  goalId: string;
  dateFormat: DateFormat;
  onClose: () => void;
  onEdit: (goal: GoalDTO) => void;
  onDelete: (goal: GoalDTO) => void;
  onChanged: () => void;
}) {
  const { data: goal, error, isLoading, mutate } = useGoal(goalId);
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    await mutate();
    onChanged();
  }, [mutate, onChanged]);

  const run = async (key: string, fn: () => Promise<unknown>, successTitle: string, successDesc?: string) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
      toast({ tone: "success", title: successTitle, description: successDesc });
      await refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: "That didn't work",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={goal?.title ?? "Goal"}
      description={goal ? `${goal.category} · ${GOAL_STATUS_LABEL[goal.status]}` : undefined}
      footer={
        goal ? (
          <>
            <Button variant="danger" size="sm" className="mr-auto" onClick={() => onDelete(goal)}>
              <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Delete
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button variant="outline" onClick={() => onEdit(goal)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Edit goal
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {isLoading && !goal ? (
        <LoadingState label="Loading goal…" />
      ) : error && !goal ? (
        <ErrorState title="Couldn't load this goal" message={error.message} onRetry={() => void mutate()} />
      ) : goal ? (
        <div className="space-y-5">
          {goal.description ? <p className="whitespace-pre-wrap break-words text-sm text-secondary">{goal.description}</p> : null}

          {/* Progress summary */}
          <div className="rounded-2xl border border-border bg-elevated/40 p-4">
            <div className="mb-2 flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">Progress</p>
                <p className="mt-0.5 text-sm text-secondary">{goal.progress.detail}</p>
              </div>
              <span className="font-manrope text-3xl font-bold leading-none text-emerald">{goal.progress.percent}%</span>
            </div>
            <ProgressBar value={goal.progress.percent} label={`${goal.title} progress`} />
            <div className="mt-3 flex flex-wrap gap-2">
              {GOAL_STATUSES.filter((s) => s !== goal.status).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      `status-${s}`,
                      () => apiFetch(`/api/v1/goals/${goal.id}`, { method: "PATCH", body: { status: s } }),
                      `Goal marked ${GOAL_STATUS_LABEL[s].toLowerCase()}`,
                    )
                  }
                >
                  Mark {GOAL_STATUS_LABEL[s].toLowerCase()}
                </Button>
              ))}
            </div>
            {goal.completedAt ? (
              <p className="mt-2 text-xs text-emerald">
                Completed on {formatInstantDate(goal.completedAt, dateFormat)}
              </p>
            ) : null}
            {goal.linkedTasks.total > 0 ? (
              <p className="mt-2 text-xs text-fg-muted">
                {goal.linkedTasks.done} of {goal.linkedTasks.total} linked tasks are done.{" "}
                <a href="/app/tasks" className="font-medium text-emerald hover:underline">
                  Open tasks
                </a>
              </p>
            ) : (
              <p className="mt-2 text-xs text-fg-muted">
                No tasks are linked to this goal yet. Link tasks from the Tasks page to connect daily work to this outcome.
              </p>
            )}
          </div>

          {goal.progressMode === "metric" ? (
            <MetricPanel
              goal={goal}
              busy={busy !== null}
              onAdjust={(next) =>
                run(
                  "metric",
                  () => apiFetch(`/api/v1/goals/${goal.id}`, { method: "PATCH", body: { currentValue: next } }),
                  "Progress updated",
                )
              }
            />
          ) : (
            <MilestonesPanel
              goal={goal}
              dateFormat={dateFormat}
              busy={busy !== null}
              onToggle={(m) =>
                run(
                  `ms-${m.id}`,
                  () =>
                    apiFetch(`/api/v1/milestones/${m.id}`, {
                      method: "PATCH",
                      body: { completed: m.completedAt === null },
                    }),
                  m.completedAt === null ? "Milestone completed" : "Milestone reopened",
                  m.title,
                )
              }
              onDelete={(m) =>
                run(
                  `msd-${m.id}`,
                  () => apiFetch(`/api/v1/milestones/${m.id}`, { method: "DELETE" }),
                  "Milestone deleted",
                  m.title,
                )
              }
              onAdd={(title, dueDate) =>
                run(
                  "ms-add",
                  () =>
                    apiFetch(`/api/v1/goals/${goal.id}/milestones`, {
                      method: "POST",
                      body: { title, dueDate },
                    }),
                  "Milestone added",
                  title,
                )
              }
            />
          )}
        </div>
      ) : null}
    </Modal>
  );
}

function MetricPanel({
  goal,
  busy,
  onAdjust,
}: {
  goal: GoalDTO;
  busy: boolean;
  onAdjust: (next: number) => void | Promise<void>;
}) {
  const [value, setValue] = useState(String(goal.currentValue));
  const target = goal.targetValue ?? 0;
  const step = target > 0 ? Math.max(0.01, Number((target / 10).toPrecision(2))) : 1;

  useEffect(() => {
    setValue(String(goal.currentValue));
  }, [goal.currentValue]);

  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
  const parsed = Number(value);
  const valid = Number.isFinite(parsed) && parsed >= 0;

  return (
    <div className="rounded-2xl border border-border p-4">
      <h3 className="mb-3 flex items-center gap-2 font-manrope text-sm font-semibold text-text">
        <TrendingUp className="h-4 w-4 text-emerald" aria-hidden="true" /> Measured progress
      </h3>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[140px] flex-1">
          <label htmlFor="metric-current" className="mb-1 block text-xs text-fg-muted">
            Current value {goal.metricUnit ? `(${goal.metricUnit})` : ""}
          </label>
          <Input
            id="metric-current"
            type="number"
            min={0}
            step="any"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            disabled={busy || goal.currentValue <= 0}
            onClick={() => void onAdjust(Math.max(0, Number((goal.currentValue - step).toFixed(4))))}
          >
            <Minus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {fmt(step)}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => void onAdjust(Number((goal.currentValue + step).toFixed(4)))}
          >
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> {fmt(step)}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !valid || parsed === goal.currentValue}
            onClick={() => void onAdjust(parsed)}
          >
            Save value
          </Button>
        </div>
      </div>
      <p className="mt-2 text-xs text-fg-muted">
        {fmt(goal.currentValue)} of {fmt(target)} {goal.metricUnit}
        {goal.currentValue >= target ? " — target reached." : ` — ${fmt(Math.max(0, target - goal.currentValue))} to go.`}
      </p>
    </div>
  );
}

function MilestonesPanel({
  goal,
  dateFormat,
  busy,
  onToggle,
  onDelete,
  onAdd,
}: {
  goal: GoalDTO;
  dateFormat: DateFormat;
  busy: boolean;
  onToggle: (m: MilestoneDTO) => void | Promise<void>;
  onDelete: (m: MilestoneDTO) => void | Promise<void>;
  onAdd: (title: string, dueDate: string | null) => void | Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const parsed = milestoneCreateSchema.safeParse({ title, dueDate: dueDate || null });
    if (!parsed.success) {
      setError(parsed.error.flatten().fieldErrors.title?.[0] ?? "Add a milestone title");
      return;
    }
    setError(null);
    await onAdd(parsed.data.title, parsed.data.dueDate ?? null);
    setTitle("");
    setDueDate("");
  };

  return (
    <div className="rounded-2xl border border-border p-4">
      <h3 className="mb-3 flex items-center gap-2 font-manrope text-sm font-semibold text-text">
        <Flag className="h-4 w-4 text-emerald" aria-hidden="true" /> Milestones
        <span className="text-xs font-normal text-fg-muted">
          {goal.progress.completedMilestones}/{goal.progress.totalMilestones} complete
        </span>
      </h3>

      {goal.milestones.length === 0 ? (
        <p className="mb-3 rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-fg-muted">
          No milestones yet. Add the checkpoints that mark real progress toward this goal.
        </p>
      ) : (
        <ul className="mb-3 divide-y divide-border/70">
          {goal.milestones.map((m) => {
            const done = m.completedAt !== null;
            return (
              <li key={m.id} className="flex items-center gap-3 py-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onToggle(m)}
                  aria-label={done ? `Reopen ${m.title}` : `Complete ${m.title}`}
                  aria-pressed={done}
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-50",
                    done ? "border-emerald bg-emerald text-obsidian" : "border-border text-transparent hover:border-emerald hover:bg-emerald/10",
                  )}
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className={cn("break-words text-sm", done ? "text-fg-muted line-through" : "text-text")}>{m.title}</p>
                  <p className="text-[11px] text-fg-muted">
                    {m.dueDate ? `Due ${formatInstantDate(new Date(`${m.dueDate}T12:00:00Z`).getTime(), "UTC", dateFormat)}` : "No due date"}
                    {done && m.completedAt ? ` · Completed ${formatInstantDate(m.completedAt, dateFormat)}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDelete(m)}
                  aria-label={`Delete milestone ${m.title}`}
                  className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-rose/10 hover:text-rose disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-start" noValidate>
        <div className="min-w-0 flex-1">
          <Input
            aria-label="New milestone title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
            placeholder="Add a milestone…"
            maxLength={160}
            error={Boolean(error)}
          />
          {error ? (
            <p role="alert" className="mt-1 text-xs text-rose">
              {error}
            </p>
          ) : null}
        </div>
        <Input
          type="date"
          aria-label="Milestone due date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          className="sm:w-40"
        />
        <Button type="submit" variant="outline" disabled={busy || title.trim().length === 0}>
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add
        </Button>
      </form>
    </div>
  );
}

// ── Goal form ────────────────────────────────────────────────────────────────

interface GoalFormState {
  title: string;
  description: string;
  category: string;
  targetDate: string;
  status: GoalStatus;
  progressMode: GoalMode;
  metricUnit: string;
  targetValue: string;
  currentValue: string;
}

function emptyGoalForm(): GoalFormState {
  return {
    title: "",
    description: "",
    category: "Personal",
    targetDate: "",
    status: "active",
    progressMode: "milestones",
    metricUnit: "",
    targetValue: "",
    currentValue: "0",
  };
}

function formFromGoal(g: GoalDTO): GoalFormState {
  return {
    title: g.title,
    description: g.description,
    category: g.category,
    targetDate: g.targetDate ?? "",
    status: g.status,
    progressMode: g.progressMode,
    metricUnit: g.metricUnit,
    targetValue: g.targetValue !== null ? String(g.targetValue) : "",
    currentValue: String(g.currentValue),
  };
}

function GoalFormModal({
  open,
  goal,
  categories,
  onClose,
  onSaved,
}: {
  open: boolean;
  goal: GoalDTO | null;
  categories: string[];
  onClose: () => void;
  onSaved: (message: string) => void | Promise<void>;
}) {
  const [form, setForm] = useState<GoalFormState>(emptyGoalForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(goal ? formFromGoal(goal) : emptyGoalForm());
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, goal]);

  const set = <K extends keyof GoalFormState>(key: K, value: GoalFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (Object.keys(e).length === 0) return e;
      const next = { ...e };
      delete next[key as string];
      delete next.targetValue;
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const payload = {
      title: form.title,
      description: form.description.trim(),
      category: form.category.trim() || "Other",
      targetDate: form.targetDate ? form.targetDate : null,
      status: form.status,
      progressMode: form.progressMode,
      metricUnit: form.progressMode === "metric" ? form.metricUnit.trim() : "",
      targetValue: form.progressMode === "metric" && form.targetValue.trim() !== "" ? Number(form.targetValue) : null,
      currentValue: form.progressMode === "metric" ? Number(form.currentValue || 0) : 0,
    };
    const parsed = goal ? goalUpdateSchema.safeParse(payload) : goalCreateSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      if (goal) {
        await apiFetch(`/api/v1/goals/${goal.id}`, { method: "PATCH", body: payload });
        await onSaved("Goal updated");
      } else {
        await apiFetch("/api/v1/goals", { method: "POST", body: payload });
        await onSaved("Goal created");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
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
      title={goal ? "Edit goal" : "New goal"}
      description={
        goal
          ? "Progress is always recalculated from your milestones or measured value."
          : "Describe the outcome and choose how you want to measure progress."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="goal-form" disabled={saving}>
            {saving ? "Saving…" : goal ? "Save changes" : "Create goal"}
          </Button>
        </>
      }
    >
      <form id="goal-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}

        <Field label="Title" htmlFor="goal-title" error={errors.title}>
          <Input
            id="goal-title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Run a half marathon"
            maxLength={160}
            error={Boolean(errors.title)}
            data-autofocus
          />
        </Field>

        <Field label="Description" htmlFor="goal-description" error={errors.description}>
          <Textarea
            id="goal-description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Why this goal matters and what success looks like…"
            rows={3}
            maxLength={2000}
            error={Boolean(errors.description)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="goal-category" error={errors.category}>
            <Input
              id="goal-category"
              list="goal-category-options"
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
              maxLength={40}
              error={Boolean(errors.category)}
            />
            <datalist id="goal-category-options">
              {[...new Set([...categories, ...GOAL_CATEGORY_SUGGESTIONS])].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Target date" htmlFor="goal-target-date" error={errors.targetDate} hint="Optional">
            <Input
              id="goal-target-date"
              type="date"
              value={form.targetDate}
              onChange={(e) => set("targetDate", e.target.value)}
              error={Boolean(errors.targetDate)}
            />
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-secondary">Track progress with</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm",
                form.progressMode === "milestones" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary",
              )}
            >
              <input
                type="radio"
                name="goal-mode"
                className="mt-0.5 accent-[var(--color-emerald)]"
                checked={form.progressMode === "milestones"}
                onChange={() => set("progressMode", "milestones")}
              />
              <span>
                <span className="block font-medium">Milestones</span>
                <span className="block text-xs text-fg-muted">Progress is the share of completed milestones.</span>
              </span>
            </label>
            <label
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-sm",
                form.progressMode === "metric" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary",
              )}
            >
              <input
                type="radio"
                name="goal-mode"
                className="mt-0.5 accent-[var(--color-emerald)]"
                checked={form.progressMode === "metric"}
                onChange={() => set("progressMode", "metric")}
              />
              <span>
                <span className="block font-medium">Measurable value</span>
                <span className="block text-xs text-fg-muted">Progress is current value ÷ target value.</span>
              </span>
            </label>
          </div>
        </fieldset>

        {form.progressMode === "metric" ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Target value" htmlFor="goal-target-value" error={errors.targetValue}>
              <Input
                id="goal-target-value"
                type="number"
                min="0.0001"
                step="any"
                value={form.targetValue}
                onChange={(e) => set("targetValue", e.target.value)}
                placeholder="e.g. 21"
                error={Boolean(errors.targetValue)}
              />
            </Field>
            <Field label="Starting value" htmlFor="goal-current-value" error={errors.currentValue}>
              <Input
                id="goal-current-value"
                type="number"
                min="0"
                step="any"
                value={form.currentValue}
                onChange={(e) => set("currentValue", e.target.value)}
                error={Boolean(errors.currentValue)}
              />
            </Field>
            <Field label="Unit" htmlFor="goal-unit" error={errors.metricUnit} hint="e.g. km, books, $">
              <Input
                id="goal-unit"
                value={form.metricUnit}
                onChange={(e) => set("metricUnit", e.target.value)}
                placeholder="Optional"
                maxLength={24}
                error={Boolean(errors.metricUnit)}
              />
            </Field>
          </div>
        ) : null}

        <Field label="Status" htmlFor="goal-status" error={errors.status}>
          <Select id="goal-status" value={form.status} onChange={(e) => set("status", e.target.value as GoalStatus)}>
            {GOAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {GOAL_STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-[11px] text-fg-subtle">
            Active goals complete automatically when every milestone is done or the target value is reached.
          </p>
        </Field>
      </form>
    </Modal>
  );
}
