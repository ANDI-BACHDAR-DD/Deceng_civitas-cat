import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Difficulty, Figure, Shape, Subtest } from "../bank/types";
import { asUser, type Actor } from "../db/client";
import { examAttempts, examPackages, formations } from "../db/schema";
import { standingOf } from "./leaderboard";

export type TopicScore = { subtest: Subtest; topic: string; questions: number; points: number; max: number; seconds: number };

/** Everything the dashboard shows, read as the person themselves. */
export async function loadDashboard(user: Actor, formationId: string | null) {
  const data = await asUser(user, async (tx) => {
    const packages = await tx.select().from(examPackages).where(ne(examPackages.category, "REMEDIAL")).orderBy(desc(examPackages.isRanked), desc(examPackages.isFree), examPackages.title);
    const attempts = await tx.select().from(examAttempts).where(ne(examAttempts.status, "IN_PROGRESS")).orderBy(desc(examAttempts.submittedAt));
    const topics = await tx.execute<TopicScore>(sql`select subtest, topic_tag as topic, questions, points, max_points as max, average_seconds as seconds from civitas.topic_scores() order by points::float / max_points, topic_tag`);
    const [formation] = formationId ? await tx.select().from(formations).where(eq(formations.id, formationId)) : [];
    return { packages, attempts, topics: [...topics], formation: formation ?? null };
  });
  const packageOf = new Map(data.packages.map((p) => [p.id, p]));
  const attempts = data.attempts.flatMap((a) => (packageOf.has(a.packageId) ? [{ ...a, total: a.totalScore ?? 0, pack: packageOf.get(a.packageId)! }] : []));
  const latest = attempts.find((a) => a.pack.isRanked) ?? null;
  const standing = latest && (await standingOf(
    { total: latest.total, tkp: latest.scoreTkp, tiu: latest.scoreTiu },
    data.formation && latest.isPassedPg ? { id: data.formation.id, quota: data.formation.quotaCount } : null,
  ));
  return { ...data, attempts, latest, standing };
}

export type ReviewedQuestion = {
  id: string; order: number; subtest: Subtest; topic: string; difficulty: Difficulty; text: string; figure: Figure | null; explanation: string;
  options: { id: string; label: string; text: string; figure: Shape[] | null; score: number }[]; selected: string | null; score: number; seconds: number;
};

/** A finished exam of this person with its answer key, or null. The database decides: attempt_review() returns nothing for anyone else's. */
export async function loadReview(user: Actor, attemptId: string) {
  const review = await asUser(user, async (tx) => {
    const [found] = await tx.select({ attempt: examAttempts, pack: examPackages }).from(examAttempts).innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(eq(examAttempts.id, attemptId));
    if (!found || found.attempt.status === "IN_PROGRESS") return null;
    const questions = await tx.execute<ReviewedQuestion>(sql`
      select question_id as id, order_number as "order", subtest, topic_tag as topic, difficulty, question_text as text, figure, explanation, options, selected_option_id as selected, score, time_spent_seconds as seconds
      from civitas.attempt_review(${attemptId})`);
    const [formation] = found.attempt.formationId ? await tx.select().from(formations).where(eq(formations.id, found.attempt.formationId)) : [];
    return { ...found, formation: formation ?? null, questions: [...questions] };
  });
  if (!review) return null;
  const { attempt, pack, formation } = review;
  const total = attempt.totalScore ?? 0;
  const standing = pack.isRanked ? await standingOf({ total, tkp: attempt.scoreTkp, tiu: attempt.scoreTiu }, formation && attempt.isPassedPg ? { id: formation.id, quota: formation.quotaCount } : null) : null;
  return { ...review, total, standing };
}

export type Running = { id: string; packageId: string; title: string; expiresAt: Date };

/** The exam this person is in the middle of. */
export const loadRunning = (user: Actor): Promise<Running | null> =>
  asUser(user, async (tx) => {
    const [row] = await tx.select({ id: examAttempts.id, packageId: examAttempts.packageId, title: examPackages.title, expiresAt: examAttempts.expiresAt }).from(examAttempts)
      .innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(and(eq(examAttempts.status, "IN_PROGRESS"), sql`${examAttempts.expiresAt} > now()`));
    return row ?? null;
  });

/** The last ranked tryout, as the starting point of the calculator. */
export const loadLatestScore = (user: Actor) =>
  asUser(user, async (tx) => {
    const [row] = await tx.select({ twk: examAttempts.scoreTwk, tiu: examAttempts.scoreTiu, tkp: examAttempts.scoreTkp }).from(examAttempts)
      .innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(sql`${examPackages.isRanked} and ${examAttempts.status} <> 'IN_PROGRESS'`).orderBy(desc(examAttempts.submittedAt)).limit(1);
    return row ?? null;
  });
