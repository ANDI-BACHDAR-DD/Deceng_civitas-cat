import "server-only";
import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ensureBank } from "./bank/load";
import { asServer, asUser } from "./db/client";
import { profiles } from "./db/schema";
import { supabaseForUser } from "./supabase/server";

export type User = {
  id: string; email: string; name: string; isDemo: boolean;
  /** Set for the shared demo account only: which of its visitors this is. */
  session: string | null;
};

/** Checks the token's signature. Reading the session cookie alone would trust whatever the browser sent. */
export const currentUser = cache(async (): Promise<User | null> => {
  const { data } = await (await supabaseForUser()).auth.getClaims();
  if (!data) return null;
  const { sub, session_id: session, email, user_metadata: meta, app_metadata: app } = data.claims as { sub: string; session_id?: string; email?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> };
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const isDemo = app?.demo === true && app?.app === "civitas";
  return { id: sub, email: email ?? "", name: text(meta?.full_name) || text(meta?.name), isDemo, session: isDemo ? (session ?? "shared") : null };
});

/** Makes the profile on the first visit. Auth is shared with other apps, so there is no sign-up trigger. */
export const ensureProfile = (user: Pick<User, "id" | "email" | "name">) =>
  asServer((tx) => tx.execute(sql`select civitas_private.ensure_profile(${user.id}, ${user.email}, ${user.name})`));

/** The signed-in user with their profile, and whether they have VIP. Never read profile.isPro: a demo visitor's VIP is not in it. Every dashboard page and action starts here. */
export const requireMember = cache(async (next = "/dashboard") => {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`);
  await ensureBank();
  const load = () => asUser(user, async (tx) => (await tx.select({ profile: profiles, vip: sql<boolean>`civitas.am_vip()` }).from(profiles).where(eq(profiles.id, user.id)))[0]);
  let member = await load();
  if (!member) {
    await ensureProfile(user);
    member = await load();
  }
  if (!member) redirect("/login?error=account");
  return { user, ...member };
});
