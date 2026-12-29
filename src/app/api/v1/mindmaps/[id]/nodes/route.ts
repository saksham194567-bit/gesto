import { created, parseJson, route } from "@/lib/server/http";
import { mindMapNodeCreateSchema } from "@/lib/validation/schemas";
import { addMindMapNode } from "@/lib/server/services/mindmaps";

export const POST = route<{ id: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, mindMapNodeCreateSchema);
  return created(addMindMapNode(user!.id, params.id, input));
});
