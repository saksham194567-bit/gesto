import { NextResponse } from "next/server";
import { clearSessionCookie, parseJson, route } from "@/lib/server/http";
import { deleteAccountSchema, updateProfileSchema } from "@/lib/validation/schemas";
import { deleteAccount, updateProfile } from "@/lib/server/services/auth-service";

export const PATCH = route(async ({ req, user, ip, userAgent }) => {
  const input = await parseJson(req, updateProfileSchema);
  const result = await updateProfile(user!.id, input, { ip, userAgent });
  return { user: result.user, verificationRequired: result.verificationRequired, emailSent: result.emailSent, dev: result.dev };
});

export const DELETE = route(async ({ req, user, sessionId, ip, userAgent }) => {
  const input = await parseJson(req, deleteAccountSchema);
  await deleteAccount(user!.id, sessionId!, input, { ip, userAgent });
  const res = NextResponse.json({ data: { ok: true } }, { headers: { "Cache-Control": "no-store" } });
  clearSessionCookie(res);
  return res;
});
