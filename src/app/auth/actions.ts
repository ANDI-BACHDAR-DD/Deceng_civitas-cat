"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentUser, ensureProfile } from "@/lib/auth";
import { ensureBank } from "@/lib/bank/load";
import { DEMO_EMAIL } from "@/lib/demo/data";
import { seedDemo } from "@/lib/demo/seed";
import { appUrl, env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { fieldErrors, type FormState } from "@/lib/form";
import { log } from "@/lib/log";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { APP_HOME, safeNext } from "@/lib/safe-next";
import { supabaseForUser } from "@/lib/supabase/server";

const credentials = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Masukkan alamat email yang benar.")),
  password: z.string().min(8, "Gunakan minimal 8 karakter.").max(72, "Gunakan paling banyak 72 karakter."),
});
const registration = credentials.extend({
  name: z.string().trim().min(2, "Masukkan minimal 2 karakter.").max(80, "Gunakan paling banyak 80 karakter."),
});

export async function login(_: FormState, form: FormData): Promise<FormState> {
  const parsed = credentials.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const { error } = await (await supabaseForUser()).auth.signInWithPassword(parsed.data);
  if (error?.code === "email_not_confirmed") return { error: "Emailmu belum dikonfirmasi. Buka dulu tautan di email pendaftaran." };
  if (error) return { error: "Email atau kata sandi salah. Kalau dulu mendaftar dengan Google, pakai tombol Google." };
  redirect(safeNext(form.get("next")));
}

export async function signup(_: FormState, form: FormData): Promise<FormState> {
  const parsed = registration.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const { email, password, name } = parsed.data;
  const { data, error } = await (await supabaseForUser()).auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: appUrl("/auth/callback") } });
  if (error) {
    log("warn", "auth.signup_failed", { code: error.code });
    if (error.code === "weak_password") return { fields: { password: "Kata sandi ini mudah ditebak. Pilih yang lain." } };
    return { error: "Akun belum bisa dibuat. Coba lagi nanti, atau buka demo untuk melihat aplikasinya." };
  }
  if (data.session) redirect(APP_HOME);
  // Supabase sends nothing when the address already has an account, so the answer covers both cases
  // without saying which one this is.
  return { success: "Kalau email ini baru, tautan konfirmasi sedang dikirim. Periksa juga folder spam. Kalau email ini pernah dipakai di sini, termasuk lewat Google, tidak ada email yang dikirim: langsung masuk saja." };
}

export async function loginWithGoogle(form: FormData) {
  const next = safeNext(form.get("next"));
  const { data, error } = await (await supabaseForUser()).auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: appUrl(`/auth/callback?next=${encodeURIComponent(next)}`) },
  });
  redirect(error || !data.url ? "/login?error=google" : data.url);
}

/** One click into the seeded candidate. The password never reaches the browser. */
export async function loginAsDemo(): Promise<void> {
  const problem = await openDemo();
  redirect(problem ? `/login?error=${problem}` : APP_HOME);
}

/** Returns the message to show on the login page, so a server problem never ends in a blank error page. */
async function openDemo(): Promise<"demo" | "busy" | null> {
  try {
    const password = env().DEMO_PASSWORD;
    if (!password) throw new Error("DEMO_PASSWORD is not set");
    await rateLimit("demo-login", clientIp(await headers()), 20, 3600);
    const { error } = await (await supabaseForUser()).auth.signInWithPassword({ email: DEMO_EMAIL, password });
    if (error) throw error;
    const user = await currentUser();
    if (!user?.isDemo) throw new Error("The demo login is not marked as the CivitasCAT demo");
    await ensureBank();
    await ensureProfile(user);
    // Put back when half an hour old, so one visitor's changes do not stay for the next.
    await seedDemo({ userId: user.id, olderThanMinutes: 30 });
    return null;
  } catch (error) {
    if (error instanceof AppError) return "busy";
    log("error", "demo.login_failed", { error });
    return "demo";
  }
}

export async function logout() {
  // "local": other visitors sharing the demo account stay signed in.
  await (await supabaseForUser()).auth.signOut({ scope: "local" });
  redirect("/");
}
