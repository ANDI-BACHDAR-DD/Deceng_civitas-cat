import { sql } from "drizzle-orm";
import { ensureBank } from "@/lib/bank/load";
import { asServer } from "@/lib/db/client";
import { countQuestions } from "@/lib/demo/seed";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import { midtransConfig } from "@/lib/midtrans";
import { redis } from "@/lib/redis";
import { aiAccess } from "@/lib/sscasn/verify";

export const dynamic = "force-dynamic";

/** What a deploy check needs to know, and nothing more: which parts are configured, whether the database answers, and whether the bank is there. */
export async function GET() {
  const config = (() => {
    try {
      return { env: "ok" as const, demo: !!env().DEMO_PASSWORD, ai: aiAccess(), payments: !midtransConfig() ? "off" : midtransConfig()!.production ? "production" : "sandbox" };
    } catch {
      return { env: "missing" as const, demo: false, ai: "off" as const, payments: "off" };
    }
  })();
  let database: "ok" | string = "skipped";
  let questions = 0;
  if (config.env === "ok") {
    try {
      const rows = await asServer((tx) => tx.execute<{ role: string }>(sql`select current_user as role`));
      database = rows[0]?.role === "civitas_app" ? "ok" : "wrong role";
      await ensureBank();
      questions = await countQuestions();
    } catch (error) {
      log("error", "health.database_failed", { error });
      // The driver's message, which names the problem (wrong password, unknown tenant) but never the secret itself.
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      database = cause instanceof Error ? cause.message.slice(0, 160) : "error";
    }
  }
  // Optional, so it does not make the app unhealthy.
  const cache = config.env === "ok" && redis() ? await redis()!.ping().then(() => "ok", () => "failed") : "off";
  const healthy = config.env === "ok" && database === "ok" && questions > 0;
  return Response.json({ ok: healthy, ...config, database, questions, redis: cache }, { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
