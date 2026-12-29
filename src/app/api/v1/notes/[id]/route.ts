import { parseJson, route } from "@/lib/server/http";
import { noteUpdateSchema } from "@/lib/validation/schemas";
import { deleteNote, getNote, updateNote } from "@/lib/server/services/notes";

export const GET = route<{ id: string }>(async ({ params, user }) => getNote(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, noteUpdateSchema);
  return updateNote(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  deleteNote(user!.id, params.id);
});
