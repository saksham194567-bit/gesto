import { NextResponse } from "next/server";
import { z } from "zod";
import { clearSessionCookie, parseJson, route } from "@/lib/server/http";
import {
  listActiveSessions,
  revokeOtherSessions,
  revokeSessionById,
  revokeAllSessions,
} from "@/lib/server/auth/session";
import { sha256Hex } from "@/lib/server/auth/tokens";

const revokeSchema = z.object({
  scope: z.enum(["one", "others", "all"]),
  sessionId: z.uuid().optional(),
});

export const GET = route(async ({ user, token }) => {
  const currentHash = token ? sha256Hex(token) : "";
  return { sessions: listActiveSessions(user!.id, currentHash) };
});

export const DELETE = route(async ({ req, user, sessionId, token }) => {
  const input = await parseJson(req, revokeSchema);
  let revoked = 0;
  if (input.scope === "one" && input.sessionId) {
    if (input.sessionId === sessionId) {
      revoked = revokeSessionById(user!.id, input.sessionId) ? 1 : 0;
      const res = NextResponse.json({ data: { ok: true, revoked } }, { headers: { "Cache-Control": "no-store" } });
      clearSessionCookie(res);
      return res;
    }
    revoked = revokeSessionById(user!.id, input.sessionId) ? 1 : 0;
  } else if (input.scope === "others") {
    revoked = revokeOtherSessions(user!.id, sessionId!);
  } else {
    revoked = revokeAllSessions(user!.id);
    const res = NextResponse.json({ data: { ok: true, revoked } }, { headers: { "Cache-Control": "no-store" } });
    clearSessionCookie(res);
    return res;
  }
  void token;
  return { ok: true, revoked };
});
