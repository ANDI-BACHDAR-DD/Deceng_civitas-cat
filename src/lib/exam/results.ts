import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Difficulty, Figure, Shape, Subtest } from "../bank/types";
import { asServer, asUser, idOf, sessionOf, type Actor, type Tx } from "../db/client";
import { examAttempts, examPackages, formations } from "../db/schema";
import { standingOf } from "./leaderboard";

export type TopicScore = { subtest: Subtest; topic: string; questions: number; points: number; max: number; seconds: number };

const topicScores = async (tx: Tx) => [...await tx.execute<TopicScore>(sql`select subtest, topic_tag as topic, questions, points, max_points as max, average_seconds as seconds from civitas.topic_scores() order by points::float / max_points, topic_tag`)];

/** All finished exams together, weakest topic first. */
export const loadTopics = (user: Actor) => asUser(user, topicScores);

/** Everything the dashboard shows, read as the person themselves. */
export async function loadDashboard(user: Actor, formationId: string | null) {
  const data = await asUser(user, async (tx) => {
    const packages = await tx.select().from(examPackages).where(ne(examPackages.category, "REMEDIAL")).orderBy(desc(examPackages.isRanked), desc(examPackages.isFree), examPackages.title);
    const attempts = await tx.select({ attempt: examAttempts, pack: examPackages }).from(examAttempts).innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(ne(examAttempts.status, "IN_PROGRESS")).orderBy(desc(examAttempts.submittedAt));
    const topics = await topicScores(tx);
    const [bank] = await tx.execute<{ open: number }>(sql`select count(*) filter (where not fixed)::int as open from civitas.mistakes()`);
    const [formation] = formationId ? await tx.select().from(formations).where(eq(formations.id, formationId)) : [];
    return { packages, attempts, topics, mistakes: bank!.open, formation: formation ?? null };
  });
  const attempts = data.attempts.map(({ attempt, pack }) => ({ ...attempt, total: attempt.totalScore ?? 0, pack }));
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
    // The same package the time before, to show what has changed.
    const [before] = questions.length ? await tx.select({ id: examAttempts.id }).from(examAttempts)
      .where(and(eq(examAttempts.packageId, found.attempt.packageId), ne(examAttempts.status, "IN_PROGRESS"), sql`${examAttempts.submittedAt} < ${found.attempt.submittedAt!.toISOString()}`)).orderBy(desc(examAttempts.submittedAt)).limit(1) : [];
    const earlier = before ? await tx.execute<{ subtest: Subtest; topic: string; share: number }>(sql`select subtest, topic_tag as topic, round(sum(score) * 100.0 / sum(max_score))::int as share from civitas.attempt_review(${before.id}) group by 1, 2`) : [];
    return { ...found, formation: formation ?? null, questions: [...questions], earlier: [...earlier] };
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

/** A package as its start page shows it. Practice sets by the AI are packages too, but only VIP members hear of them. */
export async function loadPackage(user: Actor, slug: string) {
  return asServer(async (tx) => {
    const [pack] = await tx.select().from(examPackages).where(eq(examPackages.slug, slug));
    if (!pack) return null;
    const parts = await tx.execute<{ subtest: Subtest; count: number }>(sql`select subtest, count(*)::int as count from civitas.questions where package_id = ${pack.id} group by subtest order by subtest`);
    const [used] = await tx.execute<{ yes: boolean }>(sql`
      select exists (select from civitas.exam_attempts a join civitas.exam_packages p on p.id = a.package_id and p.is_ranked
        where a.user_id = ${idOf(user)} and a.session_key is not distinct from ${sessionOf(user)} and a.status <> 'IN_PROGRESS') as yes`);
    return {
      id: pack.id, title: pack.title, description: pack.description, minutes: pack.durationMinutes, total: pack.totalQuestions, isFree: pack.isFree, parts: [...parts],
      passing: pack.passingGradeTwk === null ? null : { twk: pack.passingGradeTwk, tiu: pack.passingGradeTiu!, tkp: pack.passingGradeTkp! }, freeUsed: pack.isRanked && used!.yes,
    };
  });
}

/** The last ranked tryout, as the starting point of the calculator. */
export const loadLatestScore = (user: Actor) =>
  asUser(user, async (tx) => {
    const [row] = await tx.select({ twk: examAttempts.scoreTwk, tiu: examAttempts.scoreTiu, tkp: examAttempts.scoreTkp }).from(examAttempts)
      .innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(sql`${examPackages.isRanked} and ${examAttempts.status} <> 'IN_PROGRESS'`).orderBy(desc(examAttempts.submittedAt)).limit(1);
    return row ?? null;
  });
