"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  AlarmClock,
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Clock,
  Link2Off,
  MapPin,
  Plus,
  Repeat,
  Trash2,
} from "lucide-react";
import { useCalendarOccurrences, useMe } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field, Select, Checkbox } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import {
  ACCENTS,
  type Accent,
} from "@/lib/domain/constants";
import {
  addDaysKey,
  dateKeyTimeToUtc,
  formatAllDayRange,
  formatDateKey,
  formatMonthYear,
  formatTimeOfDay,
  formatTimeRange,
  getZonedParts,
  isDateKey,
  MONTH_SHORT,
  monthGrid,
  parseDateKey,
  startOfDayUtc,
  startOfWeekKey,
  toDateKey,
  todayKey,
  weekdayLabels,
  weekdayOfKey,
  type DateFormat,
  type TimeFormat,
} from "@/lib/domain/dates";
import {
  EVENT_COLORS,
  RECURRENCE_FREQS,
  type EventColor,
  type EventOccurrence,
  type RecurrenceFreq,
  type RecurrenceRule,
} from "@/lib/domain/recurrence";
import { eventCreateSchema, eventUpdateSchema } from "@/lib/validation/schemas";
import type { EventMasterDTO } from "@/lib/types";

type CalendarView = "day" | "three" | "week" | "month" | "agenda";

const VIEWS: { value: CalendarView; label: string; long: string }[] = [
  { value: "day", label: "Day", long: "Day view" },
  { value: "three", label: "3 days", long: "Three-day view" },
  { value: "week", label: "Week", long: "Week view" },
  { value: "month", label: "Month", long: "Month view" },
  { value: "agenda", label: "Agenda", long: "Agenda view" },
];

const AGENDA_DAYS = 30;

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

export function CalendarView() {
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data: meData } = useMe();
  const prefs = meData?.user.preferences;
  const tz = prefs?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const weekStartsOn = prefs?.weekStartsOn ?? 1;
  const timeFormat: TimeFormat = prefs?.timeFormat ?? "24h";
  const dateFormat: DateFormat = prefs?.dateFormat ?? "us";

  const [now] = useState(() => Date.now());
  const today = useMemo(() => todayKey(tz, now), [tz, now]);
  const [anchor, setAnchor] = useState<string>(() => todayKey(Intl.DateTimeFormat().resolvedOptions().timeZone));
  const [view, setView] = useState<CalendarView>("month");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EventOccurrence | null>(null);
  const [createDate, setCreateDate] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<EventOccurrence | null>(null);
  const [calendarInfoOpen, setCalendarInfoOpen] = useState(false);

  // Sync the anchor with ?date=YYYY-MM-DD deep links (search, dashboard links).
  const dateParam = searchParams.get("date");
  useEffect(() => {
    if (dateParam && isDateKey(dateParam)) {
      setAnchor(dateParam);
      setView("day");
    }
  }, [dateParam]);

  const range = useMemo(() => {
    let days: string[] = [];
    if (view === "day") days = [anchor];
    else if (view === "three") days = [anchor, addDaysKey(anchor, 1), addDaysKey(anchor, 2)];
    else if (view === "week") {
      const start = startOfWeekKey(anchor, weekStartsOn);
      days = Array.from({ length: 7 }, (_, i) => addDaysKey(start, i));
    } else if (view === "month") {
      const { year, month } = parseDateKey(anchor);
      days = monthGrid(year, month, weekStartsOn).flat();
    } else {
      days = Array.from({ length: AGENDA_DAYS + 1 }, (_, i) => addDaysKey(anchor, i));
    }
    const startKey = days[0];
    const endKeyExclusive = addDaysKey(days[days.length - 1], 1);
    return { days, startKey, endKeyExclusive };
  }, [view, anchor, weekStartsOn]);

  const startMs = useMemo(() => startOfDayUtc(range.startKey, tz), [range.startKey, tz]);
  const endMs = useMemo(() => startOfDayUtc(range.endKeyExclusive, tz), [range.endKeyExclusive, tz]);
  // Avoid fetching absurdly long windows for agenda when a month already covered it.
  const { data, error, isLoading, mutate } = useCalendarOccurrences(startMs, endMs, tz);
  const occurrences = useMemo(() => data?.occurrences ?? [], [data]);

  const revalidateAll = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/events") ||
            k.startsWith("/api/v1/calendar") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/analytics") ||
            k.startsWith("/api/v1/search")),
      ),
    ]);
  }, [mutate, globalMutate]);

  const byDay = useMemo(() => {
    const map = new Map<string, EventOccurrence[]>();
    const push = (key: string, occ: EventOccurrence) => {
      const list = map.get(key);
      if (list) list.push(occ);
      else map.set(key, [occ]);
    };
    for (const o of occurrences) {
      if (o.allDay) {
        const s = toDateKey(o.startsAt, tz);
        const e = toDateKey(Math.max(o.startsAt, o.endsAt - 1), tz);
        for (let k = s; k <= e; k = addDaysKey(k, 1)) push(k, o);
      } else {
        push(toDateKey(o.startsAt, tz), o);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return a.startsAt - b.startsAt || a.title.localeCompare(b.title);
      });
    }
    return map;
  }, [occurrences, tz]);

  const navigate = (dir: 1 | -1) => {
    if (view === "day") setAnchor((a) => addDaysKey(a, dir));
    else if (view === "three") setAnchor((a) => addDaysKey(a, dir * 3));
    else if (view === "week") setAnchor((a) => addDaysKey(a, dir * 7));
    else if (view === "agenda") setAnchor((a) => addDaysKey(a, dir * AGENDA_DAYS));
    else {
      setAnchor((a) => {
        const { year, month } = parseDateKey(a);
        const total = year * 12 + (month - 1) + dir;
        const y = Math.floor(total / 12);
        const m = (total % 12) + 1;
        return `${String(y).padStart(4, "0")}-${pad2(m)}-01`;
      });
    }
  };

  const goToday = () => setAnchor(today);

  const title = useMemo(() => {
    if (view === "day") return formatDateKey(anchor, dateFormat, { weekday: "long" });
    if (view === "agenda") return `Agenda · ${formatDateKey(anchor, dateFormat, { omitYear: anchor.slice(0, 4) === today.slice(0, 4) })}`;
    if (view === "month") {
      const { year, month } = parseDateKey(anchor);
      return formatMonthYear(year, month);
    }
    const first = range.days[0];
    const last = range.days[range.days.length - 1];
    const a = parseDateKey(first);
    const b = parseDateKey(last);
    if (a.year !== b.year) return `${MONTH_SHORT[a.month - 1]} ${a.day}, ${a.year} – ${MONTH_SHORT[b.month - 1]} ${b.day}, ${b.year}`;
    if (a.month !== b.month) return `${MONTH_SHORT[a.month - 1]} ${a.day} – ${MONTH_SHORT[b.month - 1]} ${b.day}, ${b.year}`;
    return `${MONTH_SHORT[a.month - 1]} ${a.day} – ${b.day}, ${b.year}`;
  }, [view, anchor, range.days, dateFormat, today]);

  const openCreate = (dateKey: string) => {
    setEditing(null);
    setCreateDate(dateKey);
    setFormOpen(true);
  };

  const openEdit = (occ: EventOccurrence) => {
    setCreateDate(null);
    setEditing(occ);
    setFormOpen(true);
  };

  const handleSaved = async (message: string, clearedExceptions: number) => {
    setFormOpen(false);
    setEditing(null);
    const description =
      clearedExceptions > 0
        ? `${clearedExceptions} per-occurrence ${clearedExceptions === 1 ? "edit was" : "edits were"} cleared because the series changed.`
        : undefined;
    toast({ tone: "success", title: message, description });
    await revalidateAll();
  };

  const handleDeleted = async (message: string) => {
    setDeleting(null);
    setFormOpen(false);
    setEditing(null);
    toast({ tone: "success", title: message });
    await revalidateAll();
  };

  const weekdays = useMemo(() => weekdayLabels(weekStartsOn), [weekStartsOn]);
  const monthParts = parseDateKey(anchor);
  const monthPrefix = `${monthParts.year}-${pad2(monthParts.month)}`;

  const monthWeeks = useMemo(() => {
    if (view !== "month") return [];
    return monthGrid(monthParts.year, monthParts.month, weekStartsOn);
  }, [view, monthParts.year, monthParts.month, weekStartsOn]);

  const totalInRange = useMemo(() => {
    let n = 0;
    for (const d of range.days) n += byDay.get(d)?.length ?? 0;
    return n;
  }, [range.days, byDay]);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Schedule"
        title="Calendar"
        description={`Stay ahead of your commitments. Times are shown in ${tz}.`}
        actions={
          <>
            <Button variant="outline" onClick={() => setCalendarInfoOpen(true)}>
              <Link2Off className="mr-1.5 h-4 w-4" aria-hidden="true" /> Calendars
            </Button>
            <Button onClick={() => openCreate(anchor)} data-testid="new-event-button">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New event
            </Button>
          </>
        }
      />

      {/* Toolbar */}
      <Card padding="sm" className="mb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex items-center rounded-lg border border-border bg-surface">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label="Previous period"
                className="rounded-l-lg p-2 text-fg-muted transition-colors hover:bg-elevated hover:text-text"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={goToday}
                className="border-x border-border px-3 py-2 text-xs font-medium text-secondary transition-colors hover:bg-elevated hover:text-text"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                aria-label="Next period"
                className="rounded-r-lg p-2 text-fg-muted transition-colors hover:bg-elevated hover:text-text"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <h2 className="min-w-0 truncate font-manrope text-lg font-semibold tracking-tight text-text sm:text-xl">
              {title}
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Calendar view"
            className="flex flex-wrap rounded-lg border border-border bg-surface p-1"
          >
            {VIEWS.map((v) => (
              <button
                key={v.value}
                type="button"
                role="tab"
                aria-selected={view === v.value}
                aria-label={v.long}
                onClick={() => setView(v.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  view === v.value
                    ? "bg-emerald/15 text-emerald"
                    : "text-fg-muted hover:bg-elevated hover:text-text",
                )}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {isLoading && !data ? (
        <LoadingState label="Loading your schedule…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load events" message={error.message} onRetry={() => void mutate()} />
      ) : view === "month" ? (
        <MonthGrid
          weeks={monthWeeks}
          monthPrefix={monthPrefix}
          today={today}
          weekdays={weekdays}
          byDay={byDay}
          tz={tz}
          timeFormat={timeFormat}
          dateFormat={dateFormat}
          onDayClick={openCreate}
          onMoreClick={(key) => {
            setAnchor(key);
            setView("day");
          }}
          onEventClick={openEdit}
        />
      ) : view === "agenda" ? (
        <AgendaView
          days={range.days}
          byDay={byDay}
          today={today}
          tz={tz}
          timeFormat={timeFormat}
          dateFormat={dateFormat}
          onEventClick={openEdit}
          onDayClick={openCreate}
        />
      ) : (
        <TimeGrid
          days={range.days}
          byDay={byDay}
          today={today}
          tz={tz}
          timeFormat={timeFormat}
          dateFormat={dateFormat}
          onDayClick={openCreate}
          onEventClick={openEdit}
        />
      )}

      {data && occurrences.length >= 0 ? (
        <p className="mt-3 text-xs text-fg-muted">
          {totalInRange} {totalInRange === 1 ? "entry" : "entries"} in this range · recurring events repeat automatically and are never duplicated.
        </p>
      ) : null}

      <EventFormModal
        open={formOpen}
        occurrence={editing}
        defaultDate={createDate}
        tz={tz}
        dateFormat={dateFormat}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
        onRequestDelete={(occ) => {
          setDeleting(occ);
        }}
      />

      <DeleteEventModal
        occurrence={deleting}
        tz={tz}
        timeFormat={timeFormat}
        onClose={() => setDeleting(null)}
        onDeleted={handleDeleted}
        onError={(msg) => toast({ tone: "error", title: "Couldn't delete event", description: msg })}
      />

      <ExternalCalendarsModal open={calendarInfoOpen} onClose={() => setCalendarInfoOpen(false)} />
    </div>
  );
}

// ── Grids ────────────────────────────────────────────────────────────────────

function EventPill({
  occ,
  tz,
  timeFormat,
  compact = false,
  onClick,
}: {
  occ: EventOccurrence;
  tz: string;
  timeFormat: TimeFormat;
  compact?: boolean;
  onClick: (occ: EventOccurrence) => void;
}) {
  const accent = ACCENTS[occ.color as Accent] ?? ACCENTS.emerald;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(occ);
      }}
      title={`${occ.title}${occ.allDay ? " (all day)" : ` · ${formatTimeRange(occ.startsAt, occ.endsAt, tz, timeFormat)}`}${occ.location ? ` · ${occ.location}` : ""}`}
      className={cn(
        "flex w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 text-left text-xs transition-colors hover:brightness-125",
        compact ? "py-0.5" : "py-1",
      )}
      style={{ borderColor: `${accent.hex}44`, background: accent.soft }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: accent.hex }} aria-hidden="true" />
      {!occ.allDay ? (
        <span className="shrink-0 text-[10px] tabular-nums text-fg-muted">
          {formatTimeOfDay(`${pad2(getZonedParts(occ.startsAt, tz).hour)}:${pad2(getZonedParts(occ.startsAt, tz).minute)}`, timeFormat)}
        </span>
      ) : null}
      <span className="truncate font-medium text-text">{occ.title}</span>
      {occ.isRecurring ? <Repeat className="ml-auto h-2.5 w-2.5 shrink-0 text-fg-muted" aria-hidden="true" /> : null}
    </button>
  );
}

function MonthGrid({
  weeks,
  monthPrefix,
  today,
  weekdays,
  byDay,
  tz,
  timeFormat,
  dateFormat,
  onDayClick,
  onMoreClick,
  onEventClick,
}: {
  weeks: string[][];
  monthPrefix: string;
  today: string;
  weekdays: string[];
  byDay: Map<string, EventOccurrence[]>;
  tz: string;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  onDayClick: (key: string) => void;
  onMoreClick: (key: string) => void;
  onEventClick: (occ: EventOccurrence) => void;
}) {
  void dateFormat;
  return (
    <Card padding="none" className="overflow-hidden">
      <div className="grid grid-cols-7 border-b border-border bg-elevated/40">
        {weekdays.map((w, i) => (
          <div key={`${w}-${i}`} className="px-1 py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
            {w}
          </div>
        ))}
      </div>
      <div role="grid" aria-label="Month calendar">
        {weeks.map((week, wi) => (
          <div key={wi} role="row" className="grid grid-cols-7 border-b border-border/70 last:border-b-0">
            {week.map((key) => {
              const inMonth = key.startsWith(monthPrefix);
              const isToday = key === today;
              const list = byDay.get(key) ?? [];
              const visible = list.slice(0, 3);
              const extra = list.length - visible.length;
              return (
                <div
                  key={key}
                  role="gridcell"
                  aria-label={`${key}${isToday ? " (today)" : ""}: ${list.length} ${list.length === 1 ? "event" : "events"}`}
                  onClick={() => onDayClick(key)}
                  className={cn(
                    "group relative min-h-[104px] cursor-pointer border-r border-border/60 p-1.5 last:border-r-0 sm:min-h-[124px]",
                    inMonth ? "bg-transparent" : "bg-elevated/20",
                    isToday && "bg-emerald/[0.05]",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span
                      className={cn(
                        "flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold",
                        isToday
                          ? "bg-emerald text-obsidian"
                          : inMonth
                            ? "text-text"
                            : "text-fg-subtle",
                      )}
                    >
                      {Number(key.slice(8, 10))}
                    </span>
                    <button
                      type="button"
                      aria-label={`Add event on ${key}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDayClick(key);
                      }}
                      className="rounded p-0.5 text-fg-muted opacity-0 transition-opacity hover:bg-elevated hover:text-emerald focus:opacity-100 group-hover:opacity-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1">
                    {visible.map((occ) => (
                      <EventPill
                        key={`${occ.eventId}-${occ.occurrenceDate}`}
                        occ={occ}
                        tz={tz}
                        timeFormat={timeFormat}
                        compact
                        onClick={onEventClick}
                      />
                    ))}
                    {extra > 0 ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoreClick(key);
                        }}
                        className="w-full rounded px-1 py-0.5 text-left text-[11px] font-medium text-emerald hover:bg-emerald/10"
                      >
                        +{extra} more
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Card>
  );
}

function TimeGrid({
  days,
  byDay,
  today,
  tz,
  timeFormat,
  dateFormat,
  onDayClick,
  onEventClick,
}: {
  days: string[];
  byDay: Map<string, EventOccurrence[]>;
  today: string;
  tz: string;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  onDayClick: (key: string) => void;
  onEventClick: (occ: EventOccurrence) => void;
}) {
  const single = days.length === 1;
  return (
    <Card padding="none" className="overflow-hidden">
      <div
        className={cn("grid gap-px bg-border/60", single ? "grid-cols-1" : days.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 md:grid-cols-7")}
        role="list"
        aria-label="Events by day"
      >
        {days.map((key) => {
          const list = byDay.get(key) ?? [];
          const allDay = list.filter((o) => o.allDay);
          const timed = list.filter((o) => !o.allDay);
          const isToday = key === today;
          return (
            <section
              key={key}
              role="listitem"
              aria-label={`${formatDateKey(key, dateFormat, { weekday: "long" })}: ${list.length} events`}
              className={cn("flex min-h-[220px] min-w-0 flex-col bg-surface/60", isToday && "bg-emerald/[0.04]")}
            >
              <header className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
                    {formatDateKey(key, dateFormat, { weekday: single ? "long" : "short" })}
                  </p>
                  <p className={cn("font-manrope text-sm font-semibold", isToday ? "text-emerald" : "text-text")}>
                    {single ? formatDateKey(key, dateFormat) : Number(key.slice(8, 10))}
                    {isToday ? " · Today" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Add event on ${key}`}
                  onClick={() => onDayClick(key)}
                  className="rounded-lg border border-border p-1.5 text-fg-muted transition-colors hover:border-emerald/30 hover:text-emerald"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </header>

              {allDay.length > 0 ? (
                <div className="space-y-1 border-b border-border/60 px-2 py-2">
                  {allDay.map((occ) => (
                    <EventPill key={`ad-${occ.eventId}-${occ.occurrenceDate}`} occ={occ} tz={tz} timeFormat={timeFormat} onClick={onEventClick} />
                  ))}
                </div>
              ) : null}

              <div className="flex-1 space-y-1.5 p-2">
                {timed.length === 0 && allDay.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => onDayClick(key)}
                    className="flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-transparent text-xs text-fg-subtle transition-colors hover:border-border hover:text-fg-muted"
                  >
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                    No events · click to add
                  </button>
                ) : (
                  timed.map((occ) => {
                    const accent = ACCENTS[occ.color as Accent] ?? ACCENTS.emerald;
                    return (
                      <button
                        key={`${occ.eventId}-${occ.occurrenceDate}-${occ.startsAt}`}
                        type="button"
                        onClick={() => onEventClick(occ)}
                        className="block w-full rounded-lg border-l-[3px] border-y border-r border-y-border border-r-border bg-elevated/50 px-2.5 py-2 text-left transition-colors hover:bg-elevated"
                        style={{ borderLeftColor: accent.hex }}
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-fg-muted">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatTimeRange(occ.startsAt, occ.endsAt, tz, timeFormat)}
                        </div>
                        <p className="mt-0.5 truncate text-sm font-medium text-text">{occ.title}</p>
                        {occ.location ? (
                          <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-fg-muted">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /> {occ.location}
                          </p>
                        ) : null}
                      </button>
                    );
                  })
                )}
              </div>

              {!single && list.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onDayClick(key)}
                  className="border-t border-border/60 px-3 py-2 text-left text-[11px] font-medium text-emerald hover:bg-emerald/5"
                >
                  + Add event
                </button>
              ) : null}
            </section>
          );
        })}
      </div>
    </Card>
  );
}

function AgendaView({
  days,
  byDay,
  today,
  tz,
  timeFormat,
  dateFormat,
  onEventClick,
  onDayClick,
}: {
  days: string[];
  byDay: Map<string, EventOccurrence[]>;
  today: string;
  tz: string;
  timeFormat: TimeFormat;
  dateFormat: DateFormat;
  onEventClick: (occ: EventOccurrence) => void;
  onDayClick: (key: string) => void;
}) {
  const withEvents = days.filter((d) => (byDay.get(d)?.length ?? 0) > 0);
  if (withEvents.length === 0) {
    return (
      <EmptyState
        icon={<CalendarDays className="h-5 w-5" />}
        title="Your agenda is clear"
        description={`No events in the next ${AGENDA_DAYS} days. Create one to start planning.`}
        action={
          <Button onClick={() => onDayClick(today)}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New event
          </Button>
        }
      />
    );
  }
  return (
    <div className="space-y-3">
      {withEvents.map((key) => {
        const list = byDay.get(key) ?? [];
        const isToday = key === today;
        return (
          <Card key={key} padding="none" className={cn(isToday && "border-emerald/30")}>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald">
                  {formatDateKey(key, dateFormat, { weekday: "long" })}
                </p>
                <p className="text-xs text-fg-muted">
                  {list.length} {list.length === 1 ? "event" : "events"}
                  {isToday ? " · Today" : ""}
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => onDayClick(key)}>
                <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add
              </Button>
            </div>
            <ul className="divide-y divide-border/70">
              {list.map((occ) => {
                const accent = ACCENTS[occ.color as Accent] ?? ACCENTS.emerald;
                return (
                  <li key={`${occ.eventId}-${occ.occurrenceDate}-${occ.startsAt}`}>
                    <button
                      type="button"
                      onClick={() => onEventClick(occ)}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-elevated/40"
                    >
                      <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: accent.hex }} aria-hidden="true" />
                      <span className="w-28 shrink-0 text-xs text-fg-muted sm:w-40">
                        {occ.allDay ? "All day" : formatTimeRange(occ.startsAt, occ.endsAt, tz, timeFormat)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-text">{occ.title}</span>
                        {occ.description ? <span className="mt-0.5 block truncate text-xs text-fg-muted">{occ.description}</span> : null}
                        {occ.location ? (
                          <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-fg-muted">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" /> {occ.location}
                          </span>
                        ) : null}
                      </span>
                      {occ.isRecurring ? (
                        <Badge tone="violet">
                          <Repeat className="h-3 w-3" aria-hidden="true" /> Repeats
                        </Badge>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

// ── External calendars (intentionally not connected) ─────────────────────────

function ExternalCalendarsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const providers = [
    { name: "Google Calendar", detail: "Two-way sync is not implemented yet." },
    { name: "Microsoft Outlook", detail: "Two-way sync is not implemented yet." },
    { name: "Apple Calendar (CalDAV)", detail: "Two-way sync is not implemented yet." },
  ];
  return (
    <Modal open={open} onClose={onClose} title="External calendars" description="Connect your other calendars to Gesto" size="md">
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-amber/25 bg-amber/5 p-3.5 text-sm text-amber">
          <Link2Off className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <span className="font-medium">No external calendar is connected.</span> Gesto currently keeps your schedule
            entirely in your own workspace. Nothing is imported from or exported to other calendar providers.
          </p>
        </div>
        <ul className="space-y-2">
          {providers.map((p) => (
            <li key={p.name} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-elevated/40 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">{p.name}</p>
                <p className="text-xs text-fg-muted">{p.detail}</p>
              </div>
              <Badge tone="neutral">
                <CalendarOff className="h-3 w-3" aria-hidden="true" /> Not connected
              </Badge>
            </li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-fg-muted">
          The calendar service is built around a provider-agnostic interface so connections can be added later. Until
          then, this screen only reports the honest status: no provider is linked.
        </p>
      </div>
    </Modal>
  );
}

// ── Event form ───────────────────────────────────────────────────────────────

interface EventFormState {
  title: string;
  description: string;
  location: string;
  color: EventColor;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  repeat: "none" | RecurrenceFreq;
  interval: number;
  byWeekday: number[];
  endMode: "never" | "until" | "count";
  until: string;
  count: string;
}

function defaultForm(dateKey: string): EventFormState {
  return {
    title: "",
    description: "",
    location: "",
    color: "emerald",
    allDay: false,
    startDate: dateKey,
    startTime: "09:00",
    endDate: dateKey,
    endTime: "10:00",
    repeat: "none",
    interval: 1,
    byWeekday: [],
    endMode: "never",
    until: "",
    count: "",
  };
}

function formFromOccurrence(occ: EventOccurrence, tz: string): EventFormState {
  const s = getZonedParts(occ.startsAt, tz);
  const e = getZonedParts(occ.endsAt, tz);
  const startDate = `${String(s.year).padStart(4, "0")}-${pad2(s.month)}-${pad2(s.day)}`;
  const endKeyInclusive = occ.allDay
    ? toDateKey(Math.max(occ.startsAt, occ.endsAt - 1), tz)
    : `${String(e.year).padStart(4, "0")}-${pad2(e.month)}-${pad2(e.day)}`;
  const rule = occ.recurrence;
  return {
    title: occ.title,
    description: occ.description,
    location: occ.location,
    color: occ.color,
    allDay: occ.allDay,
    startDate,
    startTime: occ.allDay ? "09:00" : `${pad2(s.hour)}:${pad2(s.minute)}`,
    endDate: endKeyInclusive,
    endTime: occ.allDay ? "10:00" : `${pad2(e.hour)}:${pad2(e.minute)}`,
    repeat: rule?.freq ?? "none",
    interval: rule?.interval ?? 1,
    byWeekday: rule?.byWeekday ?? [],
    endMode: rule?.until ? "until" : rule?.count ? "count" : "never",
    until: rule?.until ?? "",
    count: rule?.count ? String(rule.count) : "",
  };
}

function formFromMaster(master: EventMasterDTO, tz: string): EventFormState {
  const s = getZonedParts(master.startsAt, tz);
  const e = getZonedParts(master.endsAt, tz);
  const startDate = `${String(s.year).padStart(4, "0")}-${pad2(s.month)}-${pad2(s.day)}`;
  const endKeyInclusive = master.allDay
    ? toDateKey(Math.max(master.startsAt, master.endsAt - 1), tz)
    : `${String(e.year).padStart(4, "0")}-${pad2(e.month)}-${pad2(e.day)}`;
  const rule = master.recurrence;
  return {
    title: master.title,
    description: master.description,
    location: master.location,
    color: master.color,
    allDay: master.allDay,
    startDate,
    startTime: master.allDay ? "09:00" : `${pad2(s.hour)}:${pad2(s.minute)}`,
    endDate: endKeyInclusive,
    endTime: master.allDay ? "10:00" : `${pad2(e.hour)}:${pad2(e.minute)}`,
    repeat: rule?.freq ?? "none",
    interval: rule?.interval ?? 1,
    byWeekday: rule?.byWeekday ?? [],
    endMode: rule?.until ? "until" : rule?.count ? "count" : "never",
    until: rule?.until ?? "",
    count: rule?.count ? String(rule.count) : "",
  };
}

const WEEKDAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

function EventFormModal({
  open,
  occurrence,
  defaultDate,
  tz,
  dateFormat,
  onClose,
  onSaved,
  onRequestDelete,
}: {
  open: boolean;
  occurrence: EventOccurrence | null;
  defaultDate: string | null;
  tz: string;
  dateFormat: DateFormat;
  onClose: () => void;
  onSaved: (message: string, clearedExceptions: number) => void | Promise<void>;
  onRequestDelete: (occ: EventOccurrence) => void;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<EventFormState>(() => defaultForm(todayKey(tz)));
  const [scope, setScope] = useState<"single" | "all">("all");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadingScope, setLoadingScope] = useState(false);

  const isEdit = occurrence !== null;
  const isRecurringEdit = occurrence?.isRecurring === true;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    setLoadingScope(false);
    if (occurrence) {
      setScope(occurrence.isRecurring ? "single" : "all");
      setForm(formFromOccurrence(occurrence, tz));
    } else {
      setScope("all");
      setForm(defaultForm(defaultDate ?? todayKey(tz)));
    }
  }, [open, occurrence, defaultDate, tz]);

  const changeScope = async (next: "single" | "all") => {
    if (!occurrence || next === scope || loadingScope) return;
    setErrors({});
    setFormError(null);
    if (next === "single") {
      setScope("single");
      setForm(formFromOccurrence(occurrence, tz));
      return;
    }
    setLoadingScope(true);
    try {
      const master = await apiFetch<EventMasterDTO>(`/api/v1/events/${occurrence.eventId}`);
      setScope("all");
      setForm(formFromMaster(master, tz));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Couldn't load the repeating series.");
    } finally {
      setLoadingScope(false);
    }
  };

  const set = <K extends keyof EventFormState>(key: K, value: EventFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      const mapKey = key === "endTime" ? "endsAt" : key === "repeat" || key === "endMode" || key === "interval" || key === "byWeekday" || key === "until" || key === "count" ? "recurrence" : key;
      if (!(mapKey in e) && !(key in e)) return e;
      const next = { ...e };
      delete next[mapKey];
      delete next[key as string];
      return next;
    });
  };

  const toggleWeekday = (day: number) => {
    setForm((f) => {
      const has = f.byWeekday.includes(day);
      const next = has ? f.byWeekday.filter((d) => d !== day) : [...f.byWeekday, day].sort((a, b) => a - b);
      return { ...f, byWeekday: next };
    });
    setErrors((e) => {
      if (!("recurrence" in e)) return e;
      const next = { ...e };
      delete next.recurrence;
      return next;
    });
  };

  const buildRecurrence = (): RecurrenceRule | null => {
    if (form.repeat === "none") return null;
    const rule: RecurrenceRule = {
      freq: form.repeat,
      interval: Math.min(99, Math.max(1, Math.floor(Number(form.interval) || 1))),
    };
    if (form.repeat === "weekly") {
      rule.byWeekday =
        form.byWeekday.length > 0 ? [...form.byWeekday].sort((a, b) => a - b) : [weekdayOfKey(form.startDate)];
    }
    if (form.endMode === "until" && form.until) rule.until = form.until;
    if (form.endMode === "count" && form.count) rule.count = Math.max(1, Math.floor(Number(form.count) || 1));
    return rule;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const localErrors: Record<string, string> = {};
    const title = form.title.trim();
    if (!title) localErrors.title = "Title is required";
    if (!form.startDate) localErrors.startDate = "Pick a start date";
    if (!form.endDate) localErrors.endDate = "Pick an end date";
    if (!form.allDay && !form.startTime) localErrors.startTime = "Pick a start time";
    if (!form.allDay && !form.endTime) localErrors.endTime = "Pick an end time";
    if (form.startDate && form.endDate && form.endDate < form.startDate) {
      localErrors.endDate = "End date can't be before the start date";
    }
    if (form.repeat === "weekly" && form.byWeekday.length === 0) {
      // Defaults to the start day's weekday on the server; no error needed.
    }
    if (form.endMode === "until") {
      if (!form.until) localErrors.recurrence = "Pick the date the repeat ends";
      else if (form.until < form.startDate) localErrors.recurrence = "Repeat end date can't be before the first occurrence";
    }
    if (form.endMode === "count") {
      const n = Number(form.count);
      if (!form.count || !Number.isInteger(n) || n < 1 || n > 1000) localErrors.recurrence = "Enter a repeat count between 1 and 1000";
    }
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    let startsAt: number;
    let endsAt: number;
    if (form.allDay) {
      startsAt = dateKeyTimeToUtc(form.startDate, null, tz);
      // Server normalises to midnight boundaries using the date of `endsAt`; noon guarantees the inclusive end day.
      endsAt = dateKeyTimeToUtc(form.endDate === form.startDate ? form.startDate : form.endDate, "12:00", tz);
      if (form.endDate === form.startDate) endsAt = dateKeyTimeToUtc(form.startDate, "12:00", tz);
    } else {
      startsAt = dateKeyTimeToUtc(form.startDate, form.startTime, tz);
      endsAt = dateKeyTimeToUtc(form.endDate, form.endTime, tz);
      if (endsAt <= startsAt) {
        setErrors({ endsAt: "End must be after the start" });
        return;
      }
    }

    const base = {
      title,
      description: form.description.trim(),
      location: form.location.trim(),
      color: form.color,
      allDay: form.allDay,
      startsAt,
      endsAt,
    };
    const recurrence = buildRecurrence();
    const singleOccurrence = isEdit && isRecurringEdit && scope === "single";

    try {
      setSaving(true);
      if (!isEdit) {
        const payload = { ...base, timezone: tz, recurrence };
        const parsed = eventCreateSchema.safeParse(payload);
        if (!parsed.success) {
          setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
          return;
        }
        const res = await apiFetch<{ event: EventMasterDTO; conflicts: { title: string }[] }>("/api/v1/events", {
          method: "POST",
          body: payload,
        });
        await onSaved(
          "Event created",
          0,
        );
        if (res.conflicts.length > 0) {
          toast({
            tone: "info",
            title: `Overlaps with ${res.conflicts.length} ${res.conflicts.length === 1 ? "event" : "events"}`,
            description: res.conflicts.map((c) => c.title).join(", "),
          });
        }
        return;
      }

      if (!occurrence) return;
      const payload = singleOccurrence
        ? { ...base, scope: "single" as const, occurrenceDate: occurrence.occurrenceDate }
        : { ...base, scope: "all" as const, timezone: tz, recurrence };
      const parsed = eventUpdateSchema.safeParse(payload);
      if (!parsed.success) {
        setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
        return;
      }
      const res = await apiFetch<{ event: EventMasterDTO; mode: string; clearedExceptions: number; conflicts: { title: string }[] }>(
        `/api/v1/events/${occurrence.eventId}`,
        { method: "PATCH", body: payload },
      );
      const label = singleOccurrence ? "Occurrence updated" : isRecurringEdit ? "Series updated" : "Event updated";
      await onSaved(label, res.clearedExceptions ?? 0);
      if (res.conflicts.length > 0) {
        toast({
          tone: "info",
          title: `Overlaps with ${res.conflicts.length} ${res.conflicts.length === 1 ? "event" : "events"}`,
          description: res.conflicts.map((c) => c.title).join(", "),
        });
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

  const showRecurrence = !isRecurringEdit || scope === "all";

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      size="lg"
      title={isEdit ? "Edit event" : "New event"}
      description={
        isEdit && occurrence
          ? occurrence.isRecurring
            ? "This event repeats. Choose whether to change only this occurrence or the whole series."
            : undefined
          : "Times are entered in your profile time zone."
      }
      footer={
        <>
          {isEdit && occurrence ? (
            <Button
              variant="danger"
              size="sm"
              className="mr-auto"
              onClick={() => onRequestDelete(occurrence)}
              disabled={saving}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> Delete
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="event-form" disabled={saving || loadingScope}>
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create event"}
          </Button>
        </>
      }
    >
      <form id="event-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}

        {isRecurringEdit && occurrence ? (
          <fieldset className="rounded-xl border border-border bg-elevated/40 p-3">
            <legend className="px-1 text-xs font-medium text-secondary">Apply changes to</legend>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              <label className={cn("flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm", scope === "single" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary")}>
                <input
                  type="radio"
                  name="event-scope"
                  className="mt-0.5 accent-[var(--color-emerald)]"
                  checked={scope === "single"}
                  onChange={() => void changeScope("single")}
                  disabled={loadingScope}
                />
                <span>
                  <span className="block font-medium">This occurrence only</span>
                  <span className="block text-xs text-fg-muted">{formatDateKey(occurrence.occurrenceDate, dateFormat)}</span>
                </span>
              </label>
              <label className={cn("flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm", scope === "all" ? "border-emerald/40 bg-emerald/10 text-text" : "border-border text-secondary")}>
                <input
                  type="radio"
                  name="event-scope"
                  className="mt-0.5 accent-[var(--color-emerald)]"
                  checked={scope === "all"}
                  onChange={() => void changeScope("all")}
                  disabled={loadingScope}
                />
                <span>
                  <span className="block font-medium">All occurrences</span>
                  <span className="block text-xs text-fg-muted">Edits the repeating series and its schedule</span>
                </span>
              </label>
            </div>
            {loadingScope ? <p className="mt-2 text-xs text-fg-muted">Loading series…</p> : null}
          </fieldset>
        ) : null}

        <Field label="Title" htmlFor="event-title" error={errors.title}>
          <Input
            id="event-title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Design review"
            maxLength={200}
            error={Boolean(errors.title)}
            data-autofocus
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Description" htmlFor="event-description" error={errors.description} className="sm:col-span-2">
            <Textarea
              id="event-description"
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Agenda, links, preparation notes…"
              rows={2}
              maxLength={5000}
              error={Boolean(errors.description)}
            />
          </Field>
          <Field label="Location" htmlFor="event-location" error={errors.location} className="sm:col-span-2">
            <Input
              id="event-location"
              value={form.location}
              onChange={(e) => set("location", e.target.value)}
              placeholder="Optional — e.g. Studio B or a video link"
              maxLength={200}
              error={Boolean(errors.location)}
            />
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-secondary">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {EVENT_COLORS.map((c) => {
              const accent = ACCENTS[c];
              const active = form.color === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => set("color", c)}
                  aria-label={accent.label}
                  aria-pressed={active}
                  title={accent.label}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform hover:scale-105",
                    active ? "border-text" : "border-transparent",
                  )}
                >
                  <span className="h-5 w-5 rounded-full" style={{ background: accent.hex }} />
                </button>
              );
            })}
          </div>
        </fieldset>

        <Checkbox label="All-day event" checked={form.allDay} onChange={(e) => set("allDay", e.target.checked)} />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts" htmlFor="event-start-date" error={errors.startDate}>
            <div className="flex gap-2">
              <Input
                id="event-start-date"
                type="date"
                value={form.startDate}
                onChange={(e) => {
                  const value = e.target.value;
                  setForm((f) => ({
                    ...f,
                    startDate: value,
                    // Keep the end date in sync while it's still before the start.
                    endDate: f.endDate < value ? value : f.endDate,
                  }));
                }}
                error={Boolean(errors.startDate)}
              />
              {!form.allDay ? (
                <Input
                  type="time"
                  aria-label="Start time"
                  value={form.startTime}
                  onChange={(e) => set("startTime", e.target.value)}
                  className="w-32 shrink-0"
                  error={Boolean(errors.startTime)}
                />
              ) : null}
            </div>
          </Field>
          <Field
            label={form.allDay ? "Ends (inclusive)" : "Ends"}
            htmlFor="event-end-date"
            error={errors.endDate ?? errors.endsAt}
          >
            <div className="flex gap-2">
              <Input
                id="event-end-date"
                type="date"
                value={form.endDate}
                min={form.startDate || undefined}
                onChange={(e) => set("endDate", e.target.value)}
                error={Boolean(errors.endDate ?? errors.endsAt)}
              />
              {!form.allDay ? (
                <Input
                  type="time"
                  aria-label="End time"
                  value={form.endTime}
                  onChange={(e) => set("endTime", e.target.value)}
                  className="w-32 shrink-0"
                  error={Boolean(errors.endsAt ?? errors.endTime)}
                />
              ) : null}
            </div>
            {form.allDay ? (
              <p className="mt-1 text-[11px] text-fg-subtle">
                {formatAllDayRange(form.startDate, addDaysKey(form.endDate || form.startDate, 1), dateFormat)}
              </p>
            ) : null}
          </Field>
        </div>

        {showRecurrence ? (
          <div className="rounded-xl border border-border bg-elevated/30 p-3.5">
            <div className="flex items-center gap-2 text-xs font-medium text-secondary">
              <Repeat className="h-3.5 w-3.5 text-emerald" aria-hidden="true" /> Repeat
            </div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <Field label="Frequency" htmlFor="event-repeat">
                <Select
                  id="event-repeat"
                  value={form.repeat}
                  onChange={(e) => {
                    const next = e.target.value as EventFormState["repeat"];
                    setForm((f) => ({
                      ...f,
                      repeat: next,
                      byWeekday: next === "weekly" && f.byWeekday.length === 0 ? [weekdayOfKey(f.startDate)] : f.byWeekday,
                    }));
                  }}
                >
                  <option value="none">Does not repeat</option>
                  {RECURRENCE_FREQS.map((f) => (
                    <option key={f} value={f}>
                      {f === "daily" ? "Daily" : f === "weekly" ? "Weekly" : f === "monthly" ? "Monthly" : "Yearly"}
                    </option>
                  ))}
                </Select>
              </Field>
              {form.repeat !== "none" ? (
                <Field label="Every" htmlFor="event-interval" error={errors.recurrence}>
                  <div className="flex items-center gap-2">
                    <Input
                      id="event-interval"
                      type="number"
                      min={1}
                      max={99}
                      value={form.interval}
                      onChange={(e) => set("interval", Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                      className="w-24"
                    />
                    <span className="text-xs text-fg-muted">
                      {form.repeat === "daily" ? "day(s)" : form.repeat === "weekly" ? "week(s)" : form.repeat === "monthly" ? "month(s)" : "year(s)"}
                    </span>
                  </div>
                </Field>
              ) : null}
            </div>

            {form.repeat === "weekly" ? (
              <div className="mt-3">
                <p className="mb-1.5 text-xs font-medium text-secondary">Repeat on</p>
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAY_OPTIONS.map((d) => {
                    const active = form.byWeekday.includes(d.value);
                    return (
                      <button
                        key={d.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleWeekday(d.value)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                          active
                            ? "border-emerald/40 bg-emerald/15 text-emerald"
                            : "border-border text-fg-muted hover:border-emerald/30 hover:text-text",
                        )}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {form.repeat !== "none" ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Ends" htmlFor="event-end-mode">
                  <Select
                    id="event-end-mode"
                    value={form.endMode}
                    onChange={(e) => set("endMode", e.target.value as EventFormState["endMode"])}
                  >
                    <option value="never">Never</option>
                    <option value="until">On a date</option>
                    <option value="count">After a number of times</option>
                  </Select>
                </Field>
                {form.endMode === "until" ? (
                  <Field label="End date" htmlFor="event-until">
                    <Input
                      id="event-until"
                      type="date"
                      value={form.until}
                      min={form.startDate || undefined}
                      onChange={(e) => set("until", e.target.value)}
                      error={Boolean(errors.recurrence)}
                    />
                  </Field>
                ) : form.endMode === "count" ? (
                  <Field label="Occurrences" htmlFor="event-count">
                    <Input
                      id="event-count"
                      type="number"
                      min={1}
                      max={1000}
                      value={form.count}
                      onChange={(e) => set("count", e.target.value)}
                      placeholder="e.g. 10"
                      error={Boolean(errors.recurrence)}
                    />
                  </Field>
                ) : null}
                {errors.recurrence ? (
                  <p role="alert" className="text-xs text-rose sm:col-span-2">
                    {errors.recurrence}
                  </p>
                ) : null}
              </div>
            ) : null}
            {form.repeat !== "none" && (isEdit && isRecurringEdit && scope === "all") ? (
              <p className="mt-3 flex items-start gap-1.5 text-[11px] text-amber">
                <AlarmClock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                Changing the start date or repeat rule clears per-occurrence edits in this series.
              </p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-lg border border-border bg-elevated/30 px-3 py-2 text-xs text-fg-muted">
            This occurrence belongs to a repeating event. Switch to “All occurrences” to change its repeat rule.
          </p>
        )}
      </form>
    </Modal>
  );
}

// ── Delete dialog ────────────────────────────────────────────────────────────

function DeleteEventModal({
  occurrence,
  tz,
  timeFormat,
  onClose,
  onDeleted,
  onError,
}: {
  occurrence: EventOccurrence | null;
  tz: string;
  timeFormat: TimeFormat;
  onClose: () => void;
  onDeleted: (message: string) => void | Promise<void>;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState<"single" | "all" | null>(null);
  const open = occurrence !== null;

  useEffect(() => {
    if (open) setBusy(null);
  }, [open]);

  const run = async (scope: "single" | "all") => {
    if (!occurrence || busy) return;
    setBusy(scope);
    try {
      const qs = scope === "single" ? `?scope=single&occurrenceDate=${occurrence.occurrenceDate}` : "?scope=all";
      await apiFetch(`/api/v1/events/${occurrence.eventId}${qs}`, { method: "DELETE" });
      await onDeleted(scope === "single" ? "Occurrence deleted" : occurrence.isRecurring ? "Series deleted" : "Event deleted");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Please try again.");
      setBusy(null);
    }
  };

  if (!occurrence) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy !== null}
      title={occurrence.isRecurring ? "Delete repeating event" : "Delete event"}
      size="sm"
      footer={
        occurrence.isRecurring ? (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy !== null}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void run("single")} disabled={busy !== null}>
              {busy === "single" ? "Deleting…" : "This occurrence only"}
            </Button>
            <Button variant="danger" onClick={() => void run("all")} disabled={busy !== null}>
              {busy === "all" ? "Deleting…" : "All occurrences"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy !== null}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void run("all")} disabled={busy !== null}>
              {busy ? "Deleting…" : "Delete event"}
            </Button>
          </>
        )
      }
    >
      <p className="text-sm text-secondary">
        <span className="font-medium text-text">{occurrence.title}</span>
        {" · "}
        {occurrence.allDay
          ? formatAllDayRange(toDateKey(occurrence.startsAt, tz), toDateKey(Math.max(occurrence.startsAt, occurrence.endsAt - 1), tz), "us")
          : formatTimeRange(occurrence.startsAt, occurrence.endsAt, tz, timeFormat)}
      </p>
      {occurrence.isRecurring ? (
        <p className="mt-2 text-sm text-fg-muted">
          This event repeats. You can remove just{" "}
          {formatDateKey(occurrence.occurrenceDate, "us")} or the entire series. Deleting is permanent and can&apos;t be
          undone.
        </p>
      ) : (
        <p className="mt-2 text-sm text-fg-muted">This event will be permanently deleted. This can&apos;t be undone.</p>
      )}
    </Modal>
  );
}
