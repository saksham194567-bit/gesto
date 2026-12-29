import { parseJson, route } from "@/lib/server/http";
import { mindMapUpdateSchema } from "@/lib/validation/schemas";
import { deleteMindMap, getMindMap, updateMindMap } from "@/lib/server/services/mindmaps";

export const GET = route<{ id: string }>(async ({ params, user }) => getMindMap(user!.id, params.id));

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, mindMapUpdateSchema);
  return updateMindMap(user!.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => deleteMindMap(user!.id, params.id));
