import { z } from "zod";
import { parseQuery, route } from "@/lib/server/http";
import { searchAll } from "@/lib/server/services/search";

const querySchema = z.object({ q: z.string().max(100).optional() });

export const GET = route(async ({ url, user }) => {
  const { q } = parseQuery(url, querySchema);
  return searchAll(user!.id, q ?? "");
});
