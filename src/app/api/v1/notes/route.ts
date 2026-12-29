import { created, parseJson, parseQuery, route } from "@/lib/server/http";
import { noteCreateSchema, noteListQuerySchema } from "@/lib/validation/schemas";
import { createNote, listNotes } from "@/lib/server/services/notes";

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, noteListQuerySchema);
  return listNotes(user!.id, query);
});

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, noteCreateSchema);
  return created(createNote(user!.id, input));
});
