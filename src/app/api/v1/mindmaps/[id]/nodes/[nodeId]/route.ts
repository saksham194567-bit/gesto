import { parseJson, route } from "@/lib/server/http";
import { mindMapNodeUpdateSchema } from "@/lib/validation/schemas";
import { deleteMindMapNode, updateMindMapNode } from "@/lib/server/services/mindmaps";

export const PATCH = route<{ id: string; nodeId: string }>(async ({ req, params, user }) => {
  const input = await parseJson(req, mindMapNodeUpdateSchema);
  return updateMindMapNode(user!.id, params.id, params.nodeId, input);
});

export const DELETE = route<{ id: string; nodeId: string }>(async ({ params, user }) =>
  deleteMindMapNode(user!.id, params.id, params.nodeId),
);
