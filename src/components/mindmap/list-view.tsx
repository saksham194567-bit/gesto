"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { ArrowRight, Network, Pencil, Plus, Share2, Trash2 } from "lucide-react";
import { useMindMaps } from "@/lib/client/hooks";
import { apiFetch, ApiError } from "@/lib/client/api";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea, Field } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui/page";
import { firstFieldErrors } from "@/lib/client/cn";
import { formatRelativeTime } from "@/lib/domain/dates";
import { LIMITS } from "@/lib/domain/constants";
import { mindMapCreateSchema, mindMapUpdateSchema } from "@/lib/validation/schemas";
import type { MindMapSummaryDTO } from "@/lib/types";

interface MapFormState {
  title: string;
  description: string;
}

function MapFormModal({
  open,
  map,
  onClose,
  onSaved,
}: {
  open: boolean;
  map: MindMapSummaryDTO | null;
  onClose: () => void;
  onSaved: (result: MindMapSummaryDTO, created: boolean) => void | Promise<void>;
}) {
  const [form, setForm] = useState<MapFormState>({ title: "", description: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);

  // Reset the form whenever the modal opens for a different map.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm({ title: map?.title ?? "", description: map?.description ?? "" });
      setErrors({});
      setFormError(null);
      setSaving(false);
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    const payload = { title: form.title, description: form.description.trim() };
    const parsed = map ? mindMapUpdateSchema.safeParse(payload) : mindMapCreateSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(firstFieldErrors(parsed.error.flatten().fieldErrors));
      return;
    }
    setSaving(true);
    try {
      if (map) {
        const updated = await apiFetch<MindMapSummaryDTO>(`/api/v1/mindmaps/${map.id}`, {
          method: "PATCH",
          body: { title: payload.title.trim(), description: payload.description },
        });
        await onSaved(updated, false);
      } else {
        const created = await apiFetch<MindMapSummaryDTO>("/api/v1/mindmaps", {
          method: "POST",
          body: { title: payload.title.trim() || "Untitled map", description: payload.description },
        });
        await onSaved(created, true);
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
      title={map ? "Rename mind map" : "New mind map"}
      description={map ? "Update the title or description of this map." : "Start with a central idea — you can add branches right away."}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="map-form" disabled={saving}>
            {saving ? "Saving…" : map ? "Save changes" : "Create map"}
          </Button>
        </>
      }
    >
      <form id="map-form" onSubmit={submit} className="space-y-4" noValidate>
        {formError ? (
          <div role="alert" className="rounded-lg border border-rose/30 bg-rose/10 px-3 py-2.5 text-sm text-rose">
            {formError}
          </div>
        ) : null}
        <Field label="Title" htmlFor="map-title" error={errors.title} hint={map ? undefined : "Optional — defaults to “Untitled map”"}>
          <Input
            id="map-title"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="e.g. Product launch plan"
            maxLength={LIMITS.mapTitle}
            error={Boolean(errors.title)}
            data-autofocus
          />
        </Field>
        <Field label="Description" htmlFor="map-description" error={errors.description} hint="Optional">
          <Textarea
            id="map-description"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="What is this map exploring?"
            rows={2}
            maxLength={300}
            error={Boolean(errors.description)}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function MindMapListView() {
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();
  const { toast } = useToast();
  const { data, error, isLoading, mutate } = useMindMaps();
  const maps = data?.maps ?? [];

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MindMapSummaryDTO | null>(null);
  const [deleting, setDeleting] = useState<MindMapSummaryDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const revalidateAll = useCallback(async () => {
    await Promise.all([
      mutate(),
      globalMutate(
        (k) =>
          typeof k === "string" &&
          (k.startsWith("/api/v1/mindmaps") ||
            k.startsWith("/api/v1/dashboard") ||
            k.startsWith("/api/v1/search") ||
            k.startsWith("/api/v1/analytics")),
      ),
    ]);
  }, [mutate, globalMutate]);

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/mindmaps/${deleting.id}`, { method: "DELETE" });
      toast({ tone: "success", title: "Mind map deleted", description: deleting.title });
      setDeleting(null);
      await revalidateAll();
    } catch (err) {
      toast({
        tone: "error",
        title: "Couldn't delete mind map",
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Explore"
        title="Mind maps"
        description="Branch ideas outward from a central thought. Maps are arranged automatically, saved to your account, and ready to pan and zoom."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> New mind map
          </Button>
        }
      />

      {isLoading && !data ? (
        <LoadingState label="Loading mind maps…" />
      ) : error && !data ? (
        <ErrorState title="Couldn't load mind maps" message={error.message} onRetry={() => void mutate()} />
      ) : maps.length === 0 ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No mind maps yet"
          description="Create a map to think visually. Add branches from the central idea, attach notes to any node, and your layout stays tidy automatically."
          action={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Create a mind map
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {maps.map((m) => (
            <Card key={m.id} padding="none" className="group flex flex-col overflow-hidden transition-colors hover:border-emerald/30">
              <button
                type="button"
                onClick={() => router.push(`/app/mindmap/${m.id}`)}
                className="flex-1 px-5 pt-5 text-left"
              >
                <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-emerald/25 bg-emerald/10 text-emerald">
                  <Share2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="break-words font-manrope text-base font-semibold text-text group-hover:text-emerald">
                  {m.title}
                </h3>
                {m.description ? (
                  <p className="mt-1 line-clamp-2 break-words text-xs text-fg-muted">{m.description}</p>
                ) : (
                  <p className="mt-1 text-xs italic text-fg-subtle">No description</p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge tone="emerald">{m.nodeCount} {m.nodeCount === 1 ? "node" : "nodes"}</Badge>
                  <span className="text-[11px] text-fg-muted">Edited {formatRelativeTime(m.updatedAt, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone)}</span>
                </div>
              </button>
              <div className="mt-4 flex items-center justify-between border-t border-border/70 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => router.push(`/app/mindmap/${m.id}`)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald hover:underline"
                >
                  Open map <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(m);
                      setFormOpen(true);
                    }}
                    aria-label={`Rename ${m.title}`}
                    className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-elevated hover:text-emerald"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(m)}
                    aria-label={`Delete ${m.title}`}
                    className="rounded-md p-1.5 text-fg-muted transition-colors hover:bg-rose/10 hover:text-rose"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <MapFormModal
        open={formOpen}
        map={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={async (result, created) => {
          setFormOpen(false);
          setEditing(null);
          toast({ tone: "success", title: created ? "Mind map created" : "Mind map updated", description: result.title });
          await revalidateAll();
          if (created) router.push(`/app/mindmap/${result.id}`);
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this mind map?"
        description={
          deleting
            ? `“${deleting.title}” and all ${deleting.nodeCount} of its nodes will be permanently deleted. This can't be undone.`
            : ""
        }
        confirmLabel="Delete mind map"
        busy={busy}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
