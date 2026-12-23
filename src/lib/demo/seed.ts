import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { DEMO_FORMATION } from "../bank/formations";
import { PACKAGES, stableId } from "../bank/index";
import { asServer } from "../db/client";
import { attemptAnswers, examAttempts, mistakeRetries, payments, profiles, sscasnSimulations } from "../db/schema";
import { recordScore } from "../exam/leaderboard";
import { meetsPassingGrade, scoreExam } from "../exam/scoring";
import { DEMO_PROFILE, demoRuns } from "./data";

const [MINUTE, DAY] = [60_000, 86_400_000];
/** Longer than the longest exam. */
const VISIT_HOURS = 4;

/**
 * The shared demo candidate, put back when it is older than `olderThanMinutes`. The row lock makes visitors who arrive
 * together share one rebuild. The scores are added up by the code that scores real exams. Returns whether it rebuilt.
 */
export async function seedDemo({ userId, olderThanMinutes, now = new Date() }: { userId: string; olderThanMinutes?: number; now?: Date }): Promise<boolean> {
  const runs = demoRuns().map((run) => {
    const pack = PACKAGES.find((p) => p.id === run.packageId)!;
    const scores = scoreExam(run.answers.map((a) => ({ subtest: a.question.subtest, points: a.points })));
    // In the evening, when people who work have time.
    const started = new Date(Math.floor((now.getTime() - run.daysAgo * DAY) / DAY) * DAY + 12.5 * 60 * MINUTE);
    // The same id after every rebuild, so a page someone has open keeps working.
    return { ...run, id: stableId(`demo-attempt:${userId}:${run.name}`), scores, passed: pack.passing && meetsPassingGrade(scores, pack.passing), started, expires: new Date(started.getTime() + pack.minutes * MINUTE), submitted: new Date(started.getTime() + run.minutes * MINUTE) };
  });

  const rebuilt = await asServer(async (tx) => {
    const [profile] = await tx.select().from(profiles).where(eq(profiles.id, userId)).for("update");
    if (!profile) throw new Error("The demo profile does not exist yet");
    if (olderThanMinutes && profile.demoSeededAt && now.getTime() - profile.demoSeededAt.getTime() < olderThanMinutes * MINUTE) return false;
    // The prepared history starts over. What visitors did goes once it is old enough that nobody can still be busy with it.
    const old = new Date(now.getTime() - VISIT_HOURS * 60 * MINUTE);
    await tx.delete(examAttempts).where(and(eq(examAttempts.userId, userId), or(isNull(examAttempts.sessionKey), lt(examAttempts.startedAt, old))));
    await tx.delete(sscasnSimulations).where(and(eq(sscasnSimulations.userId, userId), or(isNull(sscasnSimulations.sessionKey), lt(sscasnSimulations.updatedAt, old))));
    await tx.delete(payments).where(and(eq(payments.userId, userId), or(isNull(payments.sessionKey), lt(payments.createdAt, old))));
    await tx.delete(mistakeRetries).where(and(eq(mistakeRetries.userId, userId), lt(mistakeRetries.answeredAt, old)));
    await tx.insert(examAttempts).values(runs.map((r) => ({
      id: r.id, userId, packageId: r.packageId, formationId: DEMO_FORMATION.id, status: "SUBMITTED" as const, startedAt: r.started, expiresAt: r.expires, submittedAt: r.submitted,
      scoreTwk: r.scores.twk, scoreTiu: r.scores.tiu, scoreTkp: r.scores.tkp, isPassedPg: r.passed, tabSwitchCount: r.tabs,
    })));
    await tx.insert(attemptAnswers).values(runs.flatMap((r) => {
      let at = r.started.getTime();
      return r.answers.map((a) => ({ attemptId: r.id, questionId: a.question.id, selectedOptionId: a.option, isFlagged: a.flagged, timeSpentSeconds: a.seconds, answeredAt: new Date((at += a.seconds * 1000)) }));
    }));
    await tx.update(profiles).set({ ...DEMO_PROFILE, isPro: false, demoSeededAt: now }).where(eq(profiles.id, userId));
    return true;
  });
  if (rebuilt) for (const r of runs.filter((r) => r.ranked)) await recordScore(userId, r.scores, DEMO_FORMATION.id, r.passed === true);
  return rebuilt;
}

/** How many questions the database holds, for the deploy check. */
export const countQuestions = () => asServer(async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int as n from civitas.questions q join civitas.exam_packages p on p.id = q.package_id where p.category <> 'REMEDIAL'`))[0]!.n);
