"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  AlertCircle,
  Check,
  CloudDownload,
  Download,
  FileText,
  Loader2,
  Pin,
  PinOff,
  Plus,
  Save,
  Search,
  StickyNote,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { useNotes } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Select } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import { formatInstantDateTime, formatRelativeTime, type DateFormat, type TimeFormat } from "@/lib/domain/dates";
import { LIMITS } from "@/lib/domain/constants";
import { noteUpdateSchema } from "@/lib/validation/schemas";
import type { NoteDTO } from "@/lib/types";
import { useMe } from "@/lib/client/hooks";

interface Draft {
  title: string;
  content: string;
  tagsText: string;
}

type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

function draftFromNote(n: Pick<NoteDTO, "title" | "content" | "tags">): Draft {
  return { title: n.title, content: n.content, tagsText: n.tags.join(", ") };
}

function draftKey(d: Draft): string {
  return JSON.stringify([d.title, d.content, d.tagsText]);
}

function parseTags(tagsText: string): string[] {
  const out: string[] = [];
  for (const raw of tagsText.split(",")) {
    const t = raw.trim().toLowerCase().slice(0, 24);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= LIMITS.noteTags) break;
  }
  return out;
}

function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "note";
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function noteToMarkdown(n: Pick<NoteDTO, "title" | "content" | "tags" | "updatedAt">): string {
  const lines: string[] = [];
  lines.push(`# ${n.title.trim() || "Untitled note"}`);
  if (n.tags.length > 0) lines.push("", `Tags: ${n.tags.map((t) => `#${t}`).join(" ")}`);
  lines.push("", `Last updated: ${new Date(n.updatedAt).toISOString()}`, "", "---", "", n.content);
  return lines.join("\n");
}

export function NotesView() {
  const searchParams = useSearchParams();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data: meData } = useMe();
  const dateFormat: DateFormat = meData?.user.preferences.dateFormat ?? "us";
  const timeFormat: TimeFormat = meData?.user.preferences.timeFormat ?? "24h";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [tag, setTag] = useState("all");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sort, setSort] = useState("updated");

  const [activeNote, setActiveNote] = useState<NoteDTO | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [exportingAll, setExportingAll] = useState(false);

  const draftRef = useRef<Draft | null>(null);
  const baselineRef = useRef<Draft | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const loadedIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const autoSelectedRef = useRef(false);

  draftRef.current = draft;
  baselineRef.current = baseline;
  activeIdRef.current = activeNote?.id ?? null;

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(searchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const query = useMemo(
    () => ({
      q: debouncedQ || undefined,
      tag: tag === "all" ? undefined : tag,
      pinned: pinnedOnly ? "1" : "0",
      sort,
    }),
    [debouncedQ, tag, pinnedOnly, sort],
  );

  const { data, error, isLoading, mutate: mutateList } = useNotes(query);
  const notes = useMemo(() => data?.notes ?? [], [data]);
  const allTags = useMemo(() => data?.tags ?? [], [data]);

  const updateCachedNote = useCallback(
    (note: NoteDTO) => {
      void mutateList(
        (cur) =>
          cur
            ? {
                ...cur,
                notes: cur.notes.map((n) =>
                  n.id === note.id ? { ...n, title: note.title, content: note.content, tags: note.tags, updatedAt: note.updatedAt } : n,
                ),
              }
            : cur,
        { revalidate: false },
      );
      void globalMutate(`/api/v1/notes/${note.id}`, note, { revalidate: false });
    },
    [mutateList, globalMutate],
  );

  const revalidateOther = useCallback(() => {
    void globalMutate(
      (k) =>
        typeof k === "string" &&
        (k.startsWith("/api/v1/dashboard") || k.startsWith("/api/v1/search")),
    );
  }, [globalMutate]);

  /** Persist a draft for a specific note id. Shared by autosave, manual retry and switching notes. */
  const saveNote = useCallback(
    async (noteId: string, d: Draft, opts: { manual?: boolean } = {}): Promise<boolean> => {
      const base = baselineRef.current;
      if (!opts.manual && base && draftKey(d) === draftKey(base) && activeIdRef.current === noteId) return true;
      if (savingRef.current) return false;
      const payload = {
        title: d.title.trim(),
        content: d.content,
        tags: parseTags(d.tagsText),
      };
      const parsed = noteUpdateSchema.safeParse(payload);
      if (!parsed.success) {
        if (activeIdRef.current === noteId) {
          setSaveState("error");
          setSaveError(firstFieldErrors(parsed.error.flatten().fieldErrors).title ?? firstFieldErrors(parsed.error.flatten().fieldErrors).tags ?? "This note can't be saved as entered.");
        }
        return false;
      }
      savingRef.current = true;
      if (activeIdRef.current === noteId) {
        setSaveState("saving");
        setSaveError(null);
      }
      try {
        const saved = await apiFetch<NoteDTO>(`/api/v1/notes/${noteId}`, { method: "PATCH", body: payload });
        updateCachedNote(saved);
        if (activeIdRef.current === noteId) {
          setBaseline(d);
          baselineRef.current = d;
          setSavedAt(saved.updatedAt);
          setSaveState("saved");
          setActiveNote((cur) =>
            cur && cur.id === noteId ? { ...cur, title: saved.title, content: saved.content, tags: saved.tags, updatedAt: saved.updatedAt } : cur,
          );
        }
        revalidateOther();
        return true;
      } catch (err) {
        if (activeIdRef.current === noteId) {
          setSaveState("error");
          setSaveError(err instanceof Error ? err.message : "Couldn't save this note. Check your connection.");
        }
        return false;
      } finally {
        savingRef.current = false;
      }
    },
    [updateCachedNote, revalidateOther],
  );

  // Flush any unsaved edits for the note we're leaving before switching.
  const flushCurrent = useCallback(() => {
    const id = activeIdRef.current;
    const d = draftRef.current;
    const b = baselineRef.current;
    if (id && d && b && draftKey(d) !== draftKey(b)) {
      void saveNote(id, d, { manual: true });
    }
  }, [saveNote]);

  const selectNote = useCallback(
    (note: NoteDTO | null) => {
      if (note?.id === activeIdRef.current) return;
      flushCurrent();
      setActiveNote(note);
    },
    [flushCurrent],
  );

  // Load the selected note into the editor when its id changes.
  useEffect(() => {
    if (activeNote && loadedIdRef.current !== activeNote.id) {
      loadedIdRef.current = activeNote.id;
      const d = draftFromNote(activeNote);
      setDraft(d);
      setBaseline(d);
      setSaveState("idle");
      setSaveError(null);
      setSavedAt(activeNote.updatedAt);
    } else if (!activeNote && loadedIdRef.current !== null) {
      loadedIdRef.current = null;
      setDraft(null);
      setBaseline(null);
      setSaveState("idle");
      setSaveError(null);
      setSavedAt(null);
    }
  }, [activeNote]);

  // Deep link ?note=<id> (from search) or ?new=1.
  const noteParam = searchParams.get("note");
  const newParam = searchParams.get("new");
  useEffect(() => {
    if (!noteParam) return;
    let cancelled = false;
    (async () => {
      try {
        const note = await apiFetch<NoteDTO>(`/api/v1/notes/${noteParam}`);
        if (!cancelled) selectNote(note);
      } catch {
        if (!cancelled) toast({ tone: "error", title: "Note not found", description: "It may have been deleted." });
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteParam]);

  const createNote = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      const saved = await apiFetch<NoteDTO>("/api/v1/notes", {
        method: "POST",
        body: { title: "", content: "", tags: [], pinned: false },
      });
      await mutateList();
      selectNote(saved);
      revalidateOther();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't create note",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setCreating(false);
    }
  }, [creating, mutateList, selectNote, revalidateOther, toast]);

  const newHandledRef = useRef(false);
  useEffect(() => {
    if (newParam === "1" && !newHandledRef.current) {
      newHandledRef.current = true;
      void createNote();
    }
    if (newParam !== "1") newHandledRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newParam]);

  // Auto-select the first note once the list arrives (only on wide screens / initial load).
  useEffect(() => {
    if (autoSelectedRef.current || activeIdRef.current) return;
    if (noteParam || newParam === "1") return;
    if (notes.length > 0) {
      autoSelectedRef.current = true;
      selectNote(notes[0]);
    }
  }, [notes, noteParam, newParam, selectNote]);

  // Debounced autosave whenever the draft differs from the last saved snapshot.
  useEffect(() => {
    if (!activeNote || !draft || !baseline) return;
    const noteId = activeNote.id;
    if (draftKey(draft) === draftKey(baseline)) return;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    const t = window.setTimeout(() => {
      void saveNote(noteId, draft);
    }, 800);
    return () => window.clearTimeout(t);
  }, [draft, baseline, activeNote, saveNote]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      const d = draftRef.current;
      const b = baselineRef.current;
      if (d && b && draftKey(d) !== draftKey(b)) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // Save on unmount if possible.
  useEffect(
    () => () => {
      const id = activeIdRef.current;
      const d = draftRef.current;
      const b = baselineRef.current;
      if (id && d && b && draftKey(d) !== draftKey(b)) {
        const payload = { title: d.title.trim() || "Untitled note", content: d.content, tags: parseTags(d.tagsText) };
        void fetch(`/api/v1/notes/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
          keepalive: true,
          credentials: "include",
        });
      }
    },
    [],
  );

  const handleDelete = async () => {
    if (!activeNote) return;
    setDeleting(false);
    const id = activeNote.id;
    try {
      // Cancel any pending draft for this note so autosave doesn't resurrect it.
      activeIdRef.current = null;
      loadedIdRef.current = null;
      setActiveNote(null);
      setDraft(null);
      setBaseline(null);
      await apiFetch(`/api/v1/notes/${id}`, { method: "DELETE" });
      toast({ tone: "success", title: "Note deleted", description: activeNote.title || "Untitled note" });
      const next = notes.find((n) => n.id !== id) ?? null;
      if (next) selectNote(next);
      await mutateList();
      revalidateOther();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete note",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    }
  };

  const togglePin = async () => {
    if (!activeNote || pinBusy) return;
    setPinBusy(true);
    const nextPinned = !activeNote.pinned;
    try {
      const saved = await apiFetch<NoteDTO>(`/api/v1/notes/${activeNote.id}`, {
        method: "PATCH",
        body: { pinned: nextPinned },
      });
      setActiveNote((cur) =>
        cur && cur.id === saved.id ? { ...cur, pinned: saved.pinned, updatedAt: cur.updatedAt } : cur,
      );
      await mutateList();
      toast({ tone: "success", title: nextPinned ? "Note pinned" : "Note unpinned" });
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't update pin",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setPinBusy(false);
    }
  };

  const exportCurrent = () => {
    if (!activeNote || !draft) return;
    const md = noteToMarkdown({ title: draft.title, content: draft.content, tags: parseTags(draft.tagsText), updatedAt: Date.now() });
    downloadFile(`gesto-${slugify(draft.title || "note")}.md`, md, "text/markdown;charset=utf-8");
    toast({ tone: "success", title: "Note exported", description: "Saved as a Markdown file." });
  };

  const exportAll = async () => {
    if (exportingAll) return;
    setExportingAll(true);
    try {
      const res = await apiFetch<{ notes: NoteDTO[]; tags: string[] }>("/api/v1/notes?sort=updated");
      const payload = {
        exportedAt: new Date().toISOString(),
        app: "Gesto",
        format: "notes-v1",
        notes: res.notes,
      };
      downloadFile(`gesto-notes-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
      toast({ tone: "success", title: "Notes exported", description: `${res.notes.length} ${res.notes.length === 1 ? "note" : "notes"} saved as JSON.` });
    } catch (err) {
      toast({
        tone: "error",
        title: "Export failed",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setExportingAll(false);
    }
  };

  const updateDraft = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const manualSave = async () => {
    if (!activeNote || !draft) return;
    const ok = await saveNote(activeNote.id, draft, { manual: true });
    if (ok) toast({ tone: "success", title: "Note saved" });
  };

  const activeFilterCount = (debouncedQ ? 1 : 0) + (tag !== "all" ? 1 : 0) + (pinnedOnly ? 1 : 0);
  const clearFilters = () => {
    setSearchInput("");
    setDebouncedQ("");
    setTag("all");
    setPinnedOnly(false);
  };

  const dirty = Boolean(draft && baseline && draftKey(draft) !== draftKey(baseline));
  const words = draft ? draft.content.trim().split(/\s+/).filter(Boolean).length : 0;
  const draftTags = draft ? parseTags(draft.tagsText) : [];
  const titleError = Boolean(saveState === "error" && saveError && /title/i.test(saveError));

  const saveStatus = (() => {
    if (!draft) return null;
    if (saveState === "error") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose" role="alert">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {dirty ? "Unsaved changes — save failed" : "Save failed"}
        </span>
      );
    }
    if (saveState === "saving") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted" role="status" aria-live="polite">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
        </span>
      );
    }
    if (dirty || saveState === "dirty") {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-amber" role="status" aria-live="polite">
          <Save className="h-3.5 w-3.5" aria-hidden="true" /> Unsaved changes
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald" role="status" aria-live="polite">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        {savedAt
          ? `Saved · ${formatInstantDateTime(savedAt, Intl.DateTimeFormat().resolvedOptions().timeZone, timeFormat, dateFormat)}`
          : "All changes saved"}
      </span>
    );
  })();

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        eyebrow="Thinking space"
        title="Notes"
        description="A calm place for ideas, meeting notes and plans. Changes save automatically while you type."
        actions={
          <>
            <Button variant="outline" onClick={() => void exportAll()} disabled={exportingAll}>
              <CloudDownload className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {exportingAll ? "Exporting…" : "Export all"}
            </Button>
            <Button onClick={() => void createNote()} disabled={creating} data-testid="new-note-button">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {creating ? "Creating…" : "New note"}
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* List pane */}
        <div className="space-y-3">
          <Card padding="sm">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-muted" aria-hidden="true" />
              <Input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search notes…"
                aria-label="Search notes"
                className="pl-9"
              />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Select
                aria-label="Filter by tag"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                className="h-9 text-xs"
              >
                <option value="all">All tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Sort notes"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                className="h-9 text-xs"
              >
                <option value="updated">Recently edited</option>
                <option value="created">Newest first</option>
                <option value="title">Title A–Z</option>
              </Select>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPinnedOnly((p) => !p)}
                aria-pressed={pinnedOnly}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  pinnedOnly ? "border-emerald/40 bg-emerald/15 text-emerald" : "border-border text-fg-muted hover:text-text",
                )}
              >
                <Pin className="h-3 w-3" aria-hidden="true" /> Pinned only
              </button>
              {activeFilterCount > 0 ? (
                <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 text-[11px] text-fg-muted hover:text-text">
                  <X className="h-3 w-3" aria-hidden="true" /> Clear ({activeFilterCount})
                </button>
              ) : null}
            </div>
          </Card>

          <Card padding="none" className="overflow-hidden">
            {isLoading && !data ? (
              <div className="p-4">
                <LoadingState label="Loading notes…" />
              </div>
            ) : error && !data ? (
              <div className="p-4">
                <ErrorState title="Couldn't load notes" message={error.message} onRetry={() => void mutateList()} />
              </div>
            ) : notes.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={<StickyNote className="h-5 w-5" />}
                  title={activeFilterCount > 0 ? "No notes match" : "No notes yet"}
                  description={
                    activeFilterCount > 0
                      ? "Try another search term or clear the filters."
                      : "Create your first note. It saves automatically as you write."
                  }
                  action={
                    activeFilterCount > 0 ? (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => void createNote()} disabled={creating}>
                        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> New note
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <ul className="max-h-[520px] divide-y divide-border/70 overflow-y-auto lg:max-h-[calc(100vh-320px)]" aria-label="Notes list">
                {notes.map((n) => {
                  const active = activeNote?.id === n.id;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => selectNote(n)}
                        aria-current={active ? "true" : undefined}
                        className={cn(
                          "block w-full px-4 py-3 text-left transition-colors",
                          active ? "bg-emerald/[0.07]" : "hover:bg-elevated/40",
                        )}
                      >
                        <div className="flex items-center gap-2">
                          {n.pinned ? <Pin className="h-3 w-3 shrink-0 text-emerald" aria-label="Pinned" /> : null}
                          <span className={cn("min-w-0 flex-1 truncate text-sm font-medium", active ? "text-emerald" : "text-text")}>
                            {n.title.trim() || "Untitled note"}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 break-words text-xs text-fg-muted">
                          {n.content.replace(/\s+/g, " ").trim().slice(0, 140) || "No content yet"}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {n.tags.slice(0, 3).map((t) => (
                            <span key={t} className="rounded-full bg-elevated px-1.5 py-0.5 text-[10px] text-fg-muted">
                              #{t}
                            </span>
                          ))}
                          {n.tags.length > 3 ? <span className="text-[10px] text-fg-subtle">+{n.tags.length - 3}</span> : null}
                          <span className="ml-auto text-[10px] text-fg-subtle">{formatRelativeTime(n.updatedAt, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone)}</span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        {/* Editor pane */}
        <Card padding="none" className="flex min-h-[520px] flex-col overflow-hidden">
          {!activeNote || !draft ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-elevated/60 text-emerald">
                <FileText className="h-6 w-6" aria-hidden="true" />
              </span>
              <h2 className="font-manrope text-lg font-semibold text-text">
                {notes.length === 0 ? "Start writing" : "Select a note"}
              </h2>
              <p className="mt-1 max-w-sm text-sm text-fg-muted">
                {notes.length === 0
                  ? "Notes are saved to your account automatically — no save button required. You can also export any note as Markdown."
                  : "Pick a note from the list or create a new one."}
              </p>
              {notes.length === 0 ? (
                <Button className="mt-5" onClick={() => void createNote()} disabled={creating}>
                  <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create your first note
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
                <div className="min-w-0 flex-1" aria-live="polite">
                  {saveStatus}
                </div>
                <Button variant="ghost" size="sm" onClick={() => void manualSave()} disabled={!dirty || saveState === "saving"} title="Save now">
                  <Save className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Save
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void togglePin()}
                  disabled={pinBusy}
                  aria-pressed={activeNote.pinned}
                  title={activeNote.pinned ? "Unpin note" : "Pin note"}
                >
                  {activeNote.pinned ? (
                    <>
                      <PinOff className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Unpin
                    </>
                  ) : (
                    <>
                      <Pin className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Pin
                    </>
                  )}
                </Button>
                <Button variant="ghost" size="sm" onClick={exportCurrent} title="Export this note as Markdown">
                  <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Export
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleting(true)}
                  className="text-rose hover:bg-rose/10 hover:text-rose"
                  title="Delete note"
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Delete
                </Button>
              </div>

              {saveState === "error" && saveError ? (
                <div role="alert" className="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-xs text-rose">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{saveError}</span>
                  <Button size="sm" variant="outline" onClick={() => void manualSave()} disabled={!dirty}>
                    Retry
                  </Button>
                </div>
              ) : null}

              <div className="space-y-3 px-4 pt-4 sm:px-6">
                <div>
                  <label htmlFor="note-title" className="sr-only">
                    Note title
                  </label>
                  <input
                    id="note-title"
                    value={draft.title}
                    onChange={(e) => updateDraft({ title: e.target.value })}
                    placeholder="Untitled note"
                    maxLength={LIMITS.noteTitle}
                    aria-invalid={titleError}
                    className="w-full border-0 bg-transparent p-0 font-manrope text-2xl font-bold tracking-tight text-text placeholder:text-fg-subtle focus:outline-none focus:ring-0"
                  />
                </div>

                <div>
                  <label htmlFor="note-tags" className="mb-1 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                    <Tag className="h-3 w-3" aria-hidden="true" /> Tags
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Input
                      id="note-tags"
                      value={draft.tagsText}
                      onChange={(e) => updateDraft({ tagsText: e.target.value })}
                      placeholder="work, ideas, planning (comma separated, max 12)"
                      className="h-8 min-w-[200px] flex-1 text-xs"
                    />
                  </div>
                  {draftTags.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {draftTags.map((t) => (
                        <Badge key={t} tone="emerald">
                          #{t}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-1 flex-col px-4 pb-4 pt-3 sm:px-6">
                <label htmlFor="note-content" className="sr-only">
                  Note content
                </label>
                <Textarea
                  id="note-content"
                  value={draft.content}
                  onChange={(e) => updateDraft({ content: e.target.value })}
                  placeholder="Write freely… Markdown is kept as plain text and exported cleanly."
                  maxLength={LIMITS.noteContent}
                  className="min-h-[340px] flex-1 resize-y border-0 bg-transparent px-0 font-mono text-sm leading-relaxed focus:ring-0"
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-4 py-2.5 text-[11px] text-fg-muted sm:px-6">
                <span>{words} {words === 1 ? "word" : "words"}</span>
                <span>{draft.content.length.toLocaleString()} / {LIMITS.noteContent.toLocaleString()} characters</span>
                <span className="ml-auto">
                  Created {formatInstantDateTime(activeNote.createdAt, Intl.DateTimeFormat().resolvedOptions().timeZone, timeFormat, dateFormat)}
                </span>
              </div>
            </>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={deleting}
        title="Delete this note?"
        description={
          activeNote
            ? `“${draft?.title.trim() || "Untitled note"}” will be permanently deleted. This can't be undone.`
            : ""
        }
        confirmLabel="Delete note"
        onClose={() => setDeleting(false)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
