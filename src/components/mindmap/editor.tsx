"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import {
  ArrowLeft,
  Check,
  Loader2,
  Maximize2,
  Minus,
  Network,
  Pencil,
  Plus,
  StickyNote,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useMindMap } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm";
import { ErrorState, LoadingState } from "@/components/ui/page";
import { cn, firstFieldErrors } from "@/lib/client/cn";
import {
  NODE_HEIGHT,
  collectSubtreeIds,
  connectorPath,
  findRoot,
  layoutBounds,
  layoutMindMap,
  nodeWidth,
  type PositionedNode,
} from "@/lib/domain/mindmap";
import { LIMITS } from "@/lib/domain/constants";
import { mindMapNodeUpdateSchema, mindMapUpdateSchema } from "@/lib/validation/schemas";
import type { MindMapNodeDTO } from "@/lib/types";

const BRANCH_COLORS = ["#00E676", "#5CC8FF", "#B18CFF", "#FFC857", "#FF6B81", "#8CFFB0"];
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.6;

interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

export function MindMapEditor({ mapId }: { mapId: string }) {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data: map, error, isLoading, mutate } = useMindMap(mapId);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const [viewport, setViewport] = useState<Viewport | null>(null);
  const viewportRef = useRef<Viewport | null>(null);
  viewportRef.current = viewport;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panning, setPanning] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [editingNode, setEditingNode] = useState<MindMapNodeDTO | null>(null);
  const [deletingNode, setDeletingNode] = useState<MindMapNodeDTO | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const nodes = useMemo(() => map?.nodes ?? [], [map]);
  const positions = useMemo(() => layoutMindMap(nodes), [nodes]);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const root = useMemo(() => findRoot(nodes), [nodes]);

  const didInitRef = useRef(false);
  const lastPersistedRef = useRef<string | null>(null);
  const panRef = useRef<{ pointerId: number; startX: number; startY: number; vx: number; vy: number } | null>(null);

  const fitView = useCallback((target?: Map<string, PositionedNode>) => {
    const { w, h } = sizeRef.current;
    const pos = target ?? positionsRef.current;
    const b = layoutBounds(pos, 30);
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const zoom = clamp(Math.min(w / bw, h / bh) * 0.9, MIN_ZOOM, 1.5);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const next: Viewport = { x: w / 2 - cx * zoom, y: h / 2 - cy * zoom, zoom };
    setViewport(next);
    return next;
  }, []);

  // Track the canvas size.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) => (prev.w === Math.round(rect.width) && prev.h === Math.round(rect.height) ? prev : { w: Math.round(rect.width), h: Math.round(rect.height) }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Initialise the viewport once: restore the saved view, or fit the map to screen.
  useEffect(() => {
    if (didInitRef.current || !map) return;
    if (size.w < 10 || size.h < 10) return;
    didInitRef.current = true;
    const used = map.viewport ?? fitView();
    if (map.viewport) setViewport(map.viewport);
    lastPersistedRef.current = JSON.stringify(used);
    // Select the root by default so branch actions are immediately available.
    const r = findRoot(map.nodes);
    if (r) setSelectedId((cur) => cur ?? r.id);
  }, [map, size, fitView]);

  // Select a sensible node once nodes arrive (e.g. after reload or deletion).
  useEffect(() => {
    if (!map) return;
    if (selectedId && positions.has(selectedId)) return;
    const r = findRoot(map.nodes);
    setSelectedId(r ? r.id : null);
  }, [map, positions, selectedId]);

  // Persist viewport changes (debounced) without clobbering local state.
  useEffect(() => {
    if (!didInitRef.current || !viewport) return;
    const key = JSON.stringify(viewport);
    if (key === lastPersistedRef.current) return;
    setSaveState((s) => (s === "saving" ? s : "idle"));
    const t = window.setTimeout(async () => {
      setSaveState("saving");
      try {
        await apiFetch(`/api/v1/mindmaps/${mapId}`, { method: "PATCH", body: { viewport } });
        lastPersistedRef.current = key;
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    }, 700);
    return () => window.clearTimeout(t);
  }, [viewport, mapId]);

  // Wheel zoom around the pointer (non-passive listener so we can prevent page scroll).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const v = viewportRef.current;
      if (!v) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.0015);
      const nextZoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (nextZoom === v.zoom) return;
      const wx = (mx - v.x) / v.zoom;
      const wy = (my - v.y) / v.zoom;
      setViewport({ x: mx - wx * nextZoom, y: my - wy * nextZoom, zoom: nextZoom });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Keyboard: Delete removes the selected non-root node; Escape clears selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (editingNode || deletingNode || renameOpen) return;
      if (!selectedId) return;
      const node = nodes.find((n) => n.id === selectedId);
      if (!node) return;
      if ((e.key === "Delete" || e.key === "Backspace") && node.parentId !== null) {
        e.preventDefault();
        setDeletingNode(node);
      } else if (e.key === "Escape") {
        setSelectedId(root ? root.id : null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, nodes, editingNode, deletingNode, renameOpen, root]);

  const revalidateLists = useCallback(() => {
    void globalMutate(
      (k) =>
        typeof k === "string" &&
        (k === "/api/v1/mindmaps" ||
          k.startsWith("/api/v1/dashboard") ||
          k.startsWith("/api/v1/search") ||
          k.startsWith("/api/v1/analytics")),
    );
  }, [globalMutate]);

  const zoomBy = (factor: number) => {
    const v = viewportRef.current;
    if (!v) return;
    const { w, h } = sizeRef.current;
    const nextZoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const cx = w / 2;
    const cy = h / 2;
    const wx = (cx - v.x) / v.zoom;
    const wy = (cy - v.y) / v.zoom;
    setViewport({ x: cx - wx * nextZoom, y: cy - wy * nextZoom, zoom: nextZoom });
  };

  const handleFit = () => {
    fitView();
    toast({ tone: "info", title: "View fitted", description: "Branches are auto-arranged radially around the central idea." });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.hasAttribute("data-canvas-bg")) return;
    const v = viewportRef.current;
    if (!v) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, vx: v.x, vy: v.y };
    setPanning(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    const v = viewportRef.current;
    if (!pan || !v || pan.pointerId !== e.pointerId) return;
    setViewport({ x: pan.vx + (e.clientX - pan.startX), y: pan.vy + (e.clientY - pan.startY), zoom: v.zoom });
  };

  const endPan = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panRef.current && panRef.current.pointerId === e.pointerId) {
      panRef.current = null;
      setPanning(false);
    }
  };

  const selectedNode = selectedId ? nodes.find((n) => n.id === selectedId) ?? null : null;
  const isRootSelected = selectedNode !== null && selectedNode.parentId === null;

  const addBranch = async () => {
    if (busy || !map) return;
    const parentId = selectedNode?.id ?? root?.id;
    if (!parentId) return;
    setBusy(true);
    try {
      const created = await apiFetch<MindMapNodeDTO>(`/api/v1/mindmaps/${mapId}/nodes`, {
        method: "POST",
        body: { parentId, title: "New idea" },
      });
      await mutate();
      revalidateLists();
      setSelectedId(created.id);
      setEditingNode(created);
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't add branch",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteNode = async () => {
    if (!deletingNode || !map) return;
    setBusy(true);
    const parentId = deletingNode.parentId;
    try {
      await apiFetch(`/api/v1/mindmaps/${mapId}/nodes/${deletingNode.id}`, { method: "DELETE" });
      toast({ tone: "success", title: "Branch deleted", description: deletingNode.title });
      setDeletingNode(null);
      setSelectedId(parentId ?? root?.id ?? null);
      await mutate();
      revalidateLists();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete branch",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading && !map) {
    return (
      <div className="mx-auto max-w-7xl">
        <LoadingState label="Loading mind map…" />
      </div>
    );
  }
  if (error && !map) {
    return (
      <div className="mx-auto max-w-7xl">
        <ErrorState title="Couldn't load this mind map" message={error.message} onRetry={() => void mutate()} />
      </div>
    );
  }
  if (!map) return null;

  const v = viewport ?? { x: 0, y: 0, zoom: 1 };
  const subtreeCount = deletingNode ? collectSubtreeIds(map.nodes, deletingNode.id).length : 0;

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-3">
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => router.push("/app/mindmap")} className="text-fg-muted">
          <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" /> Mind maps
        </Button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate font-manrope text-lg font-bold tracking-tight text-text sm:text-xl">{map.title}</h1>
            <button
              type="button"
              onClick={() => setRenameOpen(true)}
              aria-label="Rename mind map"
              className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-emerald"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-xs text-fg-muted">
            {map.nodeCount} {map.nodeCount === 1 ? "node" : "nodes"}
            {map.description ? ` · ${map.description}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs" aria-live="polite">
          {saveState === "saving" ? (
            <span className="inline-flex items-center gap-1.5 text-fg-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving view…
            </span>
          ) : saveState === "saved" ? (
            <span className="inline-flex items-center gap-1.5 text-emerald">
              <Check className="h-3.5 w-3.5" aria-hidden="true" /> View saved
            </span>
          ) : saveState === "error" ? (
            <span className="text-rose">View not saved</span>
          ) : null}
        </div>
      </div>

      {/* Action toolbar */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/70 p-2">
        <Button size="sm" onClick={() => void addBranch()} disabled={busy || !selectedNode} data-testid="add-branch">
          <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Add branch to {isRootSelected || !selectedNode ? "central idea" : `“${truncate(selectedNode.title, 22)}”`}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => selectedNode && setEditingNode(selectedNode)}
          disabled={!selectedNode}
        >
          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Edit node
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => selectedNode && setDeletingNode(selectedNode)}
          disabled={!selectedNode || isRootSelected || busy}
          className="text-rose hover:border-rose/40 hover:text-rose"
          title={isRootSelected ? "The central idea can't be deleted" : "Delete selected branch"}
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Delete
        </Button>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.2)}
            aria-label="Zoom out"
            className="rounded-lg border border-border bg-elevated/60 p-2 text-secondary transition-colors hover:border-emerald/30 hover:text-emerald"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center text-xs tabular-nums text-fg-muted" aria-label="Zoom level">
            {Math.round(v.zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(1.2)}
            aria-label="Zoom in"
            className="rounded-lg border border-border bg-elevated/60 p-2 text-secondary transition-colors hover:border-emerald/30 hover:text-emerald"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <Button size="sm" variant="outline" onClick={handleFit} title="Auto-arrange and fit the whole map on screen">
            <Maximize2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Auto layout &amp; fit
          </Button>
        </div>
      </div>

      {/* Canvas */}
      <div
        ref={containerRef}
        data-canvas-bg
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        role="application"
        aria-label={`Mind map canvas for ${map.title}. Drag the background to pan, scroll to zoom, and select a node to edit it.`}
        className={cn(
          "relative h-[calc(100vh-16rem)] min-h-[460px] touch-none select-none overflow-hidden rounded-2xl border border-border bg-deep",
          panning ? "cursor-grabbing" : "cursor-grab",
        )}
        style={{
          backgroundImage: "radial-gradient(circle, var(--color-border) 1px, transparent 1px)",
          backgroundSize: `${28 * v.zoom}px ${28 * v.zoom}px`,
          backgroundPosition: `${v.x}px ${v.y}px`,
        }}
      >
        <div
          data-canvas-bg
          className="absolute left-0 top-0 h-full w-full"
          style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.zoom})`, transformOrigin: "0 0" }}
        >
          {/* Connectors in world space */}
          <svg
            className="pointer-events-none absolute"
            style={{ left: -6000, top: -6000 }}
            width={12000}
            height={12000}
            viewBox="-6000 -6000 12000 12000"
            aria-hidden="true"
          >
            {nodes.map((n) => {
              if (!n.parentId) return null;
              const from = positions.get(n.parentId);
              const to = positions.get(n.id);
              if (!from || !to) return null;
              const color = BRANCH_COLORS[(to.branch < 0 ? 0 : to.branch) % BRANCH_COLORS.length];
              return (
                <path
                  key={`${n.parentId}-${n.id}`}
                  d={connectorPath(from, to)}
                  fill="none"
                  stroke={color}
                  strokeOpacity={0.55}
                  strokeWidth={to.depth <= 1 ? 2.5 : 1.8}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>

          {/* Nodes */}
          {nodes.map((n) => {
            const p = positions.get(n.id);
            if (!p) return null;
            const isRoot = n.parentId === null;
            const isSelected = selectedId === n.id;
            const color = isRoot ? BRANCH_COLORS[0] : BRANCH_COLORS[(p.branch < 0 ? 0 : p.branch) % BRANCH_COLORS.length];
            const childCount = nodes.filter((c) => c.parentId === n.id).length;
            const style: React.CSSProperties = {
              left: p.x - p.width / 2,
              top: p.y - p.height / 2,
              width: p.width,
              height: p.height,
              boxShadow: isSelected
                ? "0 0 0 2px var(--color-emerald), 0 0 0 6px var(--color-glow-weak)"
                : "0 8px 24px -12px rgba(0, 0, 0, 0.55)",
            };
            if (isRoot) {
              style.background = "linear-gradient(135deg, var(--color-emerald), color-mix(in srgb, var(--color-emerald) 70%, var(--color-forest)))";
              style.color = "var(--color-obsidian)";
              style.borderColor = "transparent";
            } else if (p.depth === 1) {
              style.background = `color-mix(in srgb, ${color} 16%, var(--color-elevated))`;
              style.borderColor = `${color}80`;
              style.color = "var(--color-text)";
            } else {
              style.background = "var(--color-elevated)";
              style.borderColor = "var(--color-border)";
              style.color = "var(--color-text)";
            }
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => setSelectedId(n.id)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(n.id);
                  setEditingNode(n);
                }}
                aria-label={`${n.title}${isRoot ? " — central idea" : ` — ${childCount} ${childCount === 1 ? "branch" : "branches"}`}${n.note ? " — has note" : ""}`}
                aria-pressed={isSelected}
                data-node-id={n.id}
                className={cn(
                  "absolute flex items-center gap-1.5 overflow-hidden rounded-2xl border-2 px-3 text-left transition-[box-shadow] focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald",
                  isRoot ? "justify-center px-4" : "",
                )}
                style={style}
              >
                {!isRoot && p.depth === 1 ? (
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
                ) : null}
                {!isRoot && p.depth > 1 ? (
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
                ) : null}
                {isRoot ? <Network className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
                <span className={cn("min-w-0 flex-1 truncate", isRoot ? "text-center text-sm font-bold" : p.depth === 1 ? "text-[13px] font-semibold" : "text-xs font-medium")}>
                  {n.title || "New idea"}
                </span>
                {n.note ? <StickyNote className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>

        {/* Hint */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
          <span className="rounded-full border border-border bg-surface/80 px-2.5 py-1 backdrop-blur">
            Drag background to pan · Scroll to zoom · Double-click a node to edit · Delete key removes a selected branch
          </span>
          {selectedNode ? (
            <span className="rounded-full border border-emerald/25 bg-surface/80 px-2.5 py-1 text-emerald backdrop-blur">
              Selected: {truncate(selectedNode.title || "New idea", 40)}
            </span>
          ) : null}
        </div>
      </div>

      {/* Node editor */}
      {editingNode ? (
        <NodeEditModal
          key={editingNode.id}
          mapId={mapId}
          node={editingNode}
          onClose={() => setEditingNode(null)}
          onSaved={async (updated) => {
            setEditingNode(null);
            await mutate();
            revalidateLists();
            if (updated) toast({ tone: "success", title: "Idea updated", description: updated.title });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deletingNode !== null}
        title="Delete this branch?"
        description={
          deletingNode
            ? subtreeCount > 1
              ? `“${deletingNode.title}” and its ${subtreeCount - 1} ${subtreeCount - 1 === 1 ? "descendant" : "descendants"} will be permanently deleted. This can't be undone.`
              : `“${deletingNode.title}” will be permanently deleted. This can't be undone.`
            : ""
        }
        confirmLabel={subtreeCount > 1 ? `Delete ${subtreeCount} nodes` : "Delete branch"}
        busy={busy}
        onClose={() => {
          if (!busy) setDeletingNode(null);
        }}
        onConfirm={() => void handleDeleteNode()}
      />

      <RenameMapModal
        open={renameOpen}
        mapId={mapId}
        initialTitle={map.title}
        initialDescription={map.description}
        onClose={() => setRenameOpen(false)}
        onSaved={async (title) => {
          setRenameOpen(false);
          await mutate();
          revalidateLists();
          toast({ tone: "success", title: "Mind map updated", description: title });
        }}
      />
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// ── Node edit modal ──────────────────────────────────────────────────────────

function NodeEditModal({
  mapId,
  node,
  onClose,
  onSaved,
}: {
  mapId: string;
  node: MindMapNodeDTO;
  onClose: () => void;
  onSaved: (updated: MindMapNodeDTO) => void | Promise<void>;
}) {
  const [title, setTitle] = useState(node.title);
  const [note, setNote] = useState(node.note);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isRoot = node.parentId === null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const parsed = mindMapNodeUpdateSchema.safeParse({ title, note });
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      const updated = await apiFetch<MindMapNodeDTO>(`/api/v1/mindmaps/${mapId}/nodes/${node.id}`, {
        method: "PATCH",
        body: { title: parsed.data.title, note: parsed.data.note ?? "" },
      });
      await onSaved(updated);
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
      open
      onClose={onClose}
      busy={saving}
      title={isRoot ? "Edit central idea" : "Edit idea"}
      description={isRoot ? "This is the root of your mind map." : "Rename this node or attach a short note."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="node-form" disabled={saving}>
            {saving ? "Saving…" : "Save idea"}
          </Button>
        </>
      }
    >
      <form id="node-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}
        <Field label="Title" htmlFor="node-title" error={errors.title}>
          <Input
            id="node-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={LIMITS.nodeTitle}
            error={Boolean(errors.title)}
            data-autofocus
            onFocus={(e) => e.currentTarget.select()}
          />
        </Field>
        <Field label="Note" htmlFor="node-note" error={errors.note} hint="Optional — shown as a small icon on the node">
          <Textarea
            id="node-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Details, links or next steps for this idea…"
            rows={3}
            maxLength={1000}
            error={Boolean(errors.note)}
          />
        </Field>
      </form>
    </Modal>
  );
}

// ── Rename map modal ─────────────────────────────────────────────────────────

function RenameMapModal({
  open,
  mapId,
  initialTitle,
  initialDescription,
  onClose,
  onSaved,
}: {
  open: boolean;
  mapId: string;
  initialTitle: string;
  initialDescription: string;
  onClose: () => void;
  onSaved: (title: string, description: string) => void | Promise<void>;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(initialTitle);
    setDescription(initialDescription);
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, initialTitle, initialDescription]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const parsed = mindMapUpdateSchema.safeParse({ title, description });
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      const saved = await apiFetch<{ title: string; description: string }>(`/api/v1/mindmaps/${mapId}`, {
        method: "PATCH",
        body: { title: parsed.data.title, description: parsed.data.description ?? "" },
      });
      await onSaved(saved.title, saved.description);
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
      title="Map details"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="rename-map-form" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <form id="rename-map-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}
        <Field label="Title" htmlFor="rename-map-title" error={errors.title}>
          <Input
            id="rename-map-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={LIMITS.mapTitle}
            error={Boolean(errors.title)}
            data-autofocus
          />
        </Field>
        <Field label="Description" htmlFor="rename-map-description" error={errors.description} hint="Optional">
          <Textarea
            id="rename-map-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={300}
            error={Boolean(errors.description)}
          />
        </Field>
      </form>
    </Modal>
  );
}
