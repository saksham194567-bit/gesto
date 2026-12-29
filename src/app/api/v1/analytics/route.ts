import { parseQuery, route } from "@/lib/server/http";
import { analyticsQuerySchema } from "@/lib/validation/schemas";
import { getAnalytics } from "@/lib/server/services/analytics";

export const GET = route(async ({ url, user }) => {
  const query = parseQuery(url, analyticsQuerySchema);
  return getAnalytics(user!.id, query.range ?? "30d");
});
