import { NextResponse } from "next/server";
import { clearSessionCookie, route } from "@/lib/server/http";
import { revokeAllSessions } from "@/lib/server/auth/session";

export const POST = route(
  async ({ user }) => {
    const revoked = revokeAllSessions(user!.id);
    const res = NextResponse.json({ data: { ok: true, revoked } }, { headers: { "Cache-Control": "no-store" } });
    clearSessionCookie(res);
    return res;
  },
  { auth: "required", verified: false },
);
