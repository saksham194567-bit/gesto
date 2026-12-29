import { created, parseJson, route } from "@/lib/server/http";
import { mindMapCreateSchema } from "@/lib/validation/schemas";
import { createMindMap, listMindMaps } from "@/lib/server/services/mindmaps";

export const GET = route(async ({ user }) => ({ maps: listMindMaps(user!.id) }));

export const POST = route(async ({ req, user }) => {
  const input = await parseJson(req, mindMapCreateSchema);
  return created(createMindMap(user!.id, input));
});
