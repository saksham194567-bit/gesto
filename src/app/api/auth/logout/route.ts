import { NextResponse } from "next/server";
import { clearSessionCookie, route } from "@/lib/server/http";
import { revokeSessionByToken } from "@/lib/server/auth/session";

export const POST = route(
  async ({ token }) => {
    if (token) revokeSessionByToken(token);
    const res = NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": "no-store" } });
    clearSessionCookie(res);
    return res;
  },
  { auth: "optional", verified: false },
);
