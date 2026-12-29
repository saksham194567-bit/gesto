import { route } from "@/lib/server/http";
import { getDashboard } from "@/lib/server/services/dashboard";

export const GET = route(async ({ user }) => getDashboard(user!.id));
