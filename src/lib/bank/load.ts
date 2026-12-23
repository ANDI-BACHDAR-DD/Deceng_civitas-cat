import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { asServer, type Tx } from "../db/client";
import { simulatedParticipants } from "../demo/participants";
import { syncLeaderboards } from "../exam/leaderboard";
import { log } from "../log";
import { FORMATIONS } from "./formations";
import { PACKAGES } from "./index";
import type { Package } from "./types";

/** Changes whenever a question, a formation or a simulated competitor does. */
export const BANK_VERSION = createHash("sha256").update(JSON.stringify([PACKAGES, FORMATIONS, simulatedParticipants()])).digest("hex").slice(0, 16);

/** Adds packages with their questions, or brings them up to date. */
export async function writePackages(tx: Tx, packs: readonly Package[]) {
  const packages = packs.map((p) => ({ ...p, drillSubtest: p.drill?.subtest, drillTopic: p.drill?.topic, count: p.questions.length, twk: p.passing?.twk, tiu: p.passing?.tiu, tkp: p.passing?.tkp, questions: undefined }));
  await tx.execute(sql`
    insert into civitas.exam_packages (id, slug, title, description, category, duration_minutes, total_questions, is_free, is_ranked, passing_grade_twk, passing_grade_tiu, passing_grade_tkp, drill_subtest, drill_topic)
    select id, slug, title, description, category, minutes, count, "isFree", "isRanked", twk, tiu, tkp, "drillSubtest", "drillTopic"
    from jsonb_to_recordset(${JSON.stringify(packages)}::jsonb) as p (id uuid, slug text, title text, description text, category civitas.package_category, minutes int, count int, "isFree" boolean, "isRanked" boolean, twk int, tiu int, tkp int, "drillSubtest" civitas.subtest, "drillTopic" text)
    on conflict (id) do update set slug = excluded.slug, title = excluded.title, description = excluded.description, category = excluded.category, duration_minutes = excluded.duration_minutes,
      total_questions = excluded.total_questions, is_free = excluded.is_free, is_ranked = excluded.is_ranked,
      passing_grade_twk = excluded.passing_grade_twk, passing_grade_tiu = excluded.passing_grade_tiu, passing_grade_tkp = excluded.passing_grade_tkp`);

  const questions = packs.flatMap((p) => p.questions.map((q) => ({ ...q, package: p.id, options: undefined })));
  await tx.execute(sql`
    insert into civitas.questions (id, package_id, subtest, topic_tag, difficulty, question_text, figure, explanation, order_number)
    select id, package, subtest, topic, level, text, nullif(figure, 'null'), why, "order"
    from jsonb_to_recordset(${JSON.stringify(questions)}::jsonb) as q (id uuid, package uuid, subtest civitas.subtest, topic text, level civitas.difficulty, text text, figure jsonb, why text, "order" int)
    on conflict (id) do update set subtest = excluded.subtest, topic_tag = excluded.topic_tag, difficulty = excluded.difficulty, question_text = excluded.question_text,
      figure = excluded.figure, explanation = excluded.explanation, order_number = excluded.order_number`);

  const options = packs.flatMap((p) => p.questions.flatMap((q) => q.options.map((o) => ({ ...o, question: q.id }))));
  await tx.execute(sql`
    insert into civitas.question_options (id, question_id, option_label, option_text, figure, score_value)
    select id, question, label, text, nullif(figure, 'null'), score
    from jsonb_to_recordset(${JSON.stringify(options)}::jsonb) as o (id uuid, question uuid, label text, text text, figure jsonb, score int)
    on conflict (id) do update set option_text = excluded.option_text, figure = excluded.figure, score_value = excluded.score_value`);
}

/**
 * Writes the bank from the code into the database when its version differs. Ids are derived from names, so finished
 * exams keep pointing at their questions, and correcting a typo is a deploy instead of a migration.
 */
export async function writeBank(): Promise<boolean> {
  return asServer(async (tx) => {
    // Servers that start together wait here, and find the work done.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('civitas:bank'))`);
    const [current] = await tx.execute<{ value: string }>(sql`select value from civitas_private.settings where key = 'bank_version'`);
    if (current?.value === BANK_VERSION) return false;

    await tx.execute(sql`
      insert into civitas.formations (id, agency_name, position_title, placement_region, education_levels, required_majors, quota_count, historical_applicants)
      select id, agency, position, region, levels, majors, quota, applicants
      from jsonb_to_recordset(${JSON.stringify(FORMATIONS)}::jsonb) as f (id uuid, agency text, position text, region text, levels jsonb, majors jsonb, quota int, applicants int)
      on conflict (id) do update set agency_name = excluded.agency_name, position_title = excluded.position_title, placement_region = excluded.placement_region,
        education_levels = excluded.education_levels, required_majors = excluded.required_majors, quota_count = excluded.quota_count, historical_applicants = excluded.historical_applicants`);

    await writePackages(tx, PACKAGES);

    await tx.execute(sql`delete from civitas_private.simulated_participants`);
    await tx.execute(sql`
      insert into civitas_private.simulated_participants (id, formation_id, score_twk, score_tiu, score_tkp)
      select id, formation, twk, tiu, tkp from jsonb_to_recordset(${JSON.stringify(simulatedParticipants())}::jsonb) as s (id uuid, formation uuid, twk int, tiu int, tkp int)`);
    await tx.execute(sql`insert into civitas_private.settings (key, value) values ('bank_version', ${BANK_VERSION}) on conflict (key) do update set value = excluded.value`);
    log("info", "bank.written", { version: BANK_VERSION, questions: PACKAGES.reduce((sum, p) => sum + p.questions.length, 0) });
    return true;
  });
}

let ready: Promise<void> | undefined;

/** Once per server: the bank in PostgreSQL, then the leaderboards in Redis. Asked again after a failure. */
export function ensureBank(): Promise<void> {
  return (ready ??= (async () => {
    await writeBank();
    await syncLeaderboards(BANK_VERSION).catch((error: unknown) => log("warn", "leaderboard.sync_failed", { error }));
  })().catch((error: unknown) => {
    ready = undefined;
    throw error;
  }));
}
