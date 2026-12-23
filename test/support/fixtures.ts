import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import { asServer } from "@/lib/db/client";

/** Superuser connection, for what Supabase Auth or a person at the console would do. */
export const admin = postgres(process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/civitas_test", { max: 4, onnotice: () => {} });

/** A new auth user, then what the app does on their first visit. */
export async function signUp({ demo = false, name = "Test User" } = {}) {
  const id = randomUUID();
  const email = `${id}@example.com`;
  await admin`insert into auth.users (id, email, raw_app_meta_data) values (${id}, ${email}, ${admin.json(demo ? { demo: true, app: "civitas" } : {})})`;
  await asServer((tx) => tx.execute(sql`select civitas_private.ensure_profile(${id}, ${email}, ${name})`));
  return id;
}

/** The PostgreSQL error code a promise fails with, whether or not Drizzle wrapped the original error. */
export async function failsWith(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    const e = error as { code?: string; cause?: { code?: string } };
    return e.cause?.code ?? e.code ?? "unknown";
  }
  return undefined;
}
export const DENIED = "42501";
