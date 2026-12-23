import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Figure, Shape, Subtest } from "../bank/types";
import { asServer, asUser, idOf, sessionOf, type Actor, type Tx } from "../db/client";
import { examAttempts, examPackages, profiles } from "../db/schema";
import { AppError } from "../errors";
import { log } from "../log";
import { redis } from "../redis";
import type { AnswerInput } from "./answers";
import { recordScore } from "./leaderboard";
import { meetsPassingGrade, scoreExam } from "./scoring";

/**
 * The clock of an exam is PostgreSQL's now(), and nothing else. The browser shows a countdown, but every answer and every
 * submission is measured against expires_at inside the same transaction that stores it. The grace period is for requests
 * that were on their way when the time ran out.
 */
export const GRACE_SECONDS = 10;
const OPEN = sql`status = 'IN_PROGRESS' and now() <= expires_at + make_interval(secs => ${GRACE_SECONDS})`;

const gone = () => new AppError(404, "NO_EXAM", "Ujian ini tidak ditemukan.");
const over = () => new AppError(409, "TIME_UP", "Waktu ujian sudah habis.");
const closed = () => new AppError(409, "FINISHED", "Ujian ini sudah selesai.");
const mine = (actor: Actor) => sql`user_id = ${idOf(actor)} and session_key is not distinct from ${sessionOf(actor)}`;

// Redis ------------------------------------------------------------------------------------------------------------

const clockKey = (id: string) => `civitas:exam:attempt:${id}:expires`;

/** Kept a little longer than the exam, so that a late request finds the answer "over" and not nothing. */
async function rememberClock(id: string, expiresAt: Date) {
  const until = expiresAt.getTime() + GRACE_SECONDS * 1000;
  await redis()?.set(clockKey(id), String(until), { px: Math.max(1000, until - Date.now() + 3_600_000) }).catch((error: unknown) => log("warn", "exam.clock_failed", { error }));
}

/**
 * Turns requests away that are certainly too late, without asking the database. It can only say no. A missing key, or a
 * Redis that is down, means nothing, and PostgreSQL decides as always.
 */
async function certainlyOver(id: string): Promise<boolean> {
  const until = await redis()?.get<string>(clockKey(id)).catch(() => null);
  // A few seconds of doubt, because this compares two machines' clocks.
  return !!until && Date.now() > Number(until) + 5_000;
}

// Starting ---------------------------------------------------------------------------------------------------------

export type Started = { attemptId: string; expiresAt: Date; resumed: boolean };

export async function startExam(actor: Actor, packageId: string): Promise<Started> {
  await closeExpired(actor);
  const started = await asServer(async (tx): Promise<Started> => {
    // The lock on the profile makes a double click, or two tabs, start one exam and find it the second time.
    const [profile] = await tx.select({ id: profiles.id, targetFormationId: profiles.targetFormationId, vip: sql<boolean>`civitas_private.is_vip(${idOf(actor)}, ${sessionOf(actor)})` }).from(profiles).where(eq(profiles.id, idOf(actor))).for("update");
    const [pack] = await tx.select().from(examPackages).where(eq(examPackages.id, packageId));
    if (!profile || !pack) throw new AppError(404, "NO_PACKAGE", "Paket ini tidak ditemukan.");
    const [running] = await tx.select().from(examAttempts).where(and(eq(examAttempts.status, "IN_PROGRESS"), mine(actor)));
    if (running?.packageId === packageId) return { attemptId: running.id, expiresAt: running.expiresAt, resumed: true };
    if (running) throw new AppError(409, "ANOTHER_EXAM", "Kamu masih mengerjakan ujian lain. Selesaikan dulu ujian itu.");
    if (!pack.isFree && !profile.vip) throw new AppError(403, "VIP_ONLY", "Paket ini hanya untuk anggota VIP.");
    // One full tryout is free. A demo visitor has their own, whatever the prepared history holds.
    if (pack.isRanked && !profile.vip) {
      const used = await tx.select({ id: examAttempts.id }).from(examAttempts).innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(and(eq(examPackages.isRanked, true), mine(actor))).limit(1);
      if (used.length) throw new AppError(403, "FREE_TRYOUT_USED", "Tryout lengkap gratismu sudah dipakai. Dengan VIP kamu bisa mengulanginya sepuasnya.");
    }
    const [attempt] = await tx.insert(examAttempts).values({
      userId: profile.id, sessionKey: sessionOf(actor), packageId, formationId: profile.targetFormationId, startedAt: sql`now()`, expiresAt: sql`now() + make_interval(mins => ${pack.durationMinutes})`,
    }).returning({ id: examAttempts.id, expiresAt: examAttempts.expiresAt });
    return { attemptId: attempt!.id, expiresAt: attempt!.expiresAt, resumed: false };
  });
  await rememberClock(started.attemptId, started.expiresAt);
  return started;
}

// The room ---------------------------------------------------------------------------------------------------------

export type RoomQuestion = { id: string; order: number; subtest: Subtest; text: string; figure: Figure | null; options: { id: string; label: string; text: string; figure: Shape[] | null }[] };
export type RoomAnswer = { questionId: string; optionId: string | null; flagged: boolean; seconds: number };
export type Room = { attemptId: string; title: string; remainingMs: number; tabSwitches: number; questions: RoomQuestion[]; answers: RoomAnswer[] };

/**
 * Everything the exam room shows, read as the candidate. That role has no right to the answer key, so this query could not
 * send it along even by mistake. Null when the exam is over: the page then goes on to the result.
 */
export async function loadRoom(actor: Actor, attemptId: string): Promise<Room | "over" | null> {
  const room = await asUser(actor, async (tx): Promise<Room | "over" | null> => {
    const [found] = await tx.execute<{ title: string; status: string; remaining: number; tabs: number }>(sql`
      select p.title, a.status, (extract(epoch from a.expires_at - now()) * 1000)::float8 as remaining, a.tab_switch_count as tabs
      from civitas.exam_attempts a join civitas.exam_packages p on p.id = a.package_id where a.id = ${attemptId}`);
    if (!found) return null;
    if (found.status !== "IN_PROGRESS" || found.remaining <= 0) return "over";
    const questions = await tx.execute<RoomQuestion>(sql`
      select q.id, (row_number() over (order by q.subtest, civitas.question_place(a.id, q.id)))::int as "order", q.subtest, q.question_text as text, q.figure,
        (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.option_label, 'text', o.option_text, 'figure', o.figure) order by o.option_label) from civitas.question_options o where o.question_id = q.id) as options
      from civitas.exam_attempts a join civitas.questions q on q.package_id = a.package_id where a.id = ${attemptId} order by 2`);
    const answers = await tx.execute<RoomAnswer>(sql`
      select question_id as "questionId", selected_option_id as "optionId", is_flagged as flagged, time_spent_seconds as seconds from civitas.attempt_answers where attempt_id = ${attemptId}`);
    return { attemptId, title: found.title, remainingMs: found.remaining, tabSwitches: found.tabs, questions: [...questions], answers: [...answers] };
  });
  if (room === "over") await submitExam(actor, attemptId);
  return room;
}

// Answers ----------------------------------------------------------------------------------------------------------

/** Stores answers of an exam whose row the caller has locked. Questions of another package are left out by the join. */
async function store(tx: Tx, attemptId: string, { answers, tabSwitches }: AnswerInput) {
  if (answers.length) {
    try {
      await tx.execute(sql`
        insert into civitas.attempt_answers as a (attempt_id, question_id, selected_option_id, is_flagged, time_spent_seconds)
        select e.id, i.question, i.option, i.flagged, i.seconds
        from jsonb_to_recordset(${JSON.stringify(answers.map((a) => ({ question: a.questionId, option: a.optionId, flagged: a.flagged, seconds: a.seconds })))}::jsonb) as i (question uuid, option uuid, flagged boolean, seconds int)
        join civitas.exam_attempts e on e.id = ${attemptId}
        join civitas.questions q on q.id = i.question and q.package_id = e.package_id
        on conflict (attempt_id, question_id) do update set
          selected_option_id = excluded.selected_option_id, is_flagged = excluded.is_flagged,
          -- Time only adds up. A second tab that has seen less of a question does not take any away.
          time_spent_seconds = greatest(a.time_spent_seconds, excluded.time_spent_seconds),
          answered_at = case when a.selected_option_id is distinct from excluded.selected_option_id then now() else a.answered_at end`);
    } catch (error) {
      // The foreign key: an option that belongs to another question.
      if ((error as { cause?: { code?: string } }).cause?.code === "23503") throw new AppError(422, "WRONG_OPTION", "Jawaban ini bukan pilihan dari soalnya.");
      throw error;
    }
  }
  if (tabSwitches) await tx.execute(sql`update civitas.exam_attempts set tab_switch_count = greatest(tab_switch_count, ${tabSwitches}) where id = ${attemptId}`);
}

/** Saves a batch, and tells the browser how much time is really left. */
export async function saveAnswers(actor: Actor, attemptId: string, input: AnswerInput): Promise<{ remainingMs: number }> {
  if (await certainlyOver(attemptId)) throw over();
  return asServer(async (tx) => {
    const [exam] = await tx.execute<{ status: string; open: boolean; remaining: number }>(sql`
      select status, ${OPEN} as open, (extract(epoch from expires_at - now()) * 1000)::float8 as remaining
      from civitas.exam_attempts where id = ${attemptId} and ${mine(actor)} for no key update`);
    if (!exam) throw gone();
    if (exam.status !== "IN_PROGRESS") throw closed();
    if (!exam.open) throw over();
    await store(tx, attemptId, input);
    return { remainingMs: Math.max(0, exam.remaining) };
  });
}

// Finishing --------------------------------------------------------------------------------------------------------

/**
 * Ends an exam and scores it. Safe to call twice: the second call finds it finished. Answers that come along are stored
 * while the exam is still open. After that they are dropped, and what was saved in time is what counts.
 */
export async function submitExam(actor: Actor, attemptId: string, last?: AnswerInput): Promise<{ attemptId: string }> {
  const finished = await asServer(async (tx) => {
    const [exam] = await tx.execute<{ status: string; open: boolean }>(sql`select status, ${OPEN} as open from civitas.exam_attempts where id = ${attemptId} and ${mine(actor)} for update`);
    if (!exam) throw gone();
    if (exam.status !== "IN_PROGRESS") return null;
    if (exam.open && last) await store(tx, attemptId, last);
    return score(tx, attemptId, exam.open);
  });
  if (finished) await publish(finished);
  return { attemptId };
}

type Finished = { attemptId: string; userId: string; ranked: boolean; formationId: string | null; passed: boolean | null; scores: ReturnType<typeof scoreExam> };

/** Adds up a locked exam with scoreExam(), the only place that knows the rules. */
async function score(tx: Tx, attemptId: string, inTime: boolean): Promise<Finished> {
  const [exam] = await tx.select({ attempt: examAttempts, pack: examPackages }).from(examAttempts).innerJoin(examPackages, eq(examPackages.id, examAttempts.packageId)).where(eq(examAttempts.id, attemptId));
  const { attempt, pack } = exam!;
  const rows = await tx.execute<{ subtest: Subtest; points: number | null }>(sql`
    select q.subtest, o.score_value as points from civitas.questions q
    left join civitas.attempt_answers a on a.question_id = q.id and a.attempt_id = ${attemptId}
    left join civitas.question_options o on o.id = a.selected_option_id where q.package_id = ${attempt.packageId}`);
  const scores = scoreExam(rows);
  const passed = pack.passingGradeTwk === null ? null : meetsPassingGrade(scores, { twk: pack.passingGradeTwk, tiu: pack.passingGradeTiu!, tkp: pack.passingGradeTkp! });
  await tx.update(examAttempts).set({
    status: inTime ? "SUBMITTED" : "EXPIRED", submittedAt: sql`least(now(), expires_at)`, scoreTwk: scores.twk, scoreTiu: scores.tiu, scoreTkp: scores.tkp, scoreSkb: scores.skb, isPassedPg: passed,
  }).where(eq(examAttempts.id, attemptId));
  // A demo visitor's result is theirs to see, but does not enter the ranking.
  return { attemptId, userId: attempt.userId, ranked: pack.isRanked && attempt.sessionKey === null, formationId: attempt.formationId, passed, scores };
}

/** After the commit, so Redis never holds a result that PostgreSQL does not. */
async function publish({ attemptId, userId, ranked, formationId, passed, scores }: Finished) {
  if (ranked) await recordScore(userId, scores, formationId, passed === true);
  await redis()?.del(clockKey(attemptId)).catch(() => undefined);
}

/**
 * Closes exams whose time ran out while nobody was looking, this person's or, without one, a few of everybody's. Rows that
 * are being submitted right now are skipped.
 */
export async function closeExpired(actor?: Actor, limit = 10): Promise<number> {
  const closedExams = await asServer(async (tx) => {
    const late = await tx.execute<{ id: string }>(sql`
      select id from civitas.exam_attempts where status = 'IN_PROGRESS' and now() > expires_at + make_interval(secs => ${GRACE_SECONDS}) ${actor ? sql`and ${mine(actor)}` : sql``}
      order by expires_at limit ${limit} for update skip locked`);
    const done: Finished[] = [];
    for (const { id } of late) done.push(await score(tx, id, false));
    return done;
  });
  for (const exam of closedExams) await publish(exam);
  return closedExams.length;
}
