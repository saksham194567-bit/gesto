import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { validateSessionToken } from "@/lib/server/auth/session";
import { SESSION } from "@/lib/domain/constants";
import { AppShell } from "@/components/shell";
import type { SessionUser } from "@/lib/types";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION.cookieName)?.value ?? null;

  let user: SessionUser | null = null;

  if (token) {
    const validated = validateSessionToken(token);
    if (validated) {
      user = validated.user;
    }
  }

  if (!user) {
    redirect("/auth/login");
  }

  return <AppShell user={user}>{children}</AppShell>;
}
