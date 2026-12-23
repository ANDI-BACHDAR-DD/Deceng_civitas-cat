import "server-only";
import { sql } from "drizzle-orm";
import type { Difficulty, Figure, Shape, Subtest } from "../bank/types";
import { asServer, asUser, idOf, sessionOf, type Actor } from "../db/client";
import { AppError } from "../errors";

export type Mistake = {
  id: string; packageTitle: string; byAi: boolean; subtest: Subtest; topic: string; difficulty: Difficulty; text: string; figure: Figure | null; explanation: string;
  options: { id: string; label: string; text: string; figure: Shape[] | null; score: number }[];
  selected: string | null; score: number; timesWrong: number; tries: number; fixed: boolean;
};

/** Every question this person has lost points on, with its key. The database decides which ones: see civitas.mistakes(). */
export const loadMistakes = (user: Actor): Promise<Mistake[]> =>
  asUser(user, async (tx) => [...await tx.execute<Mistake>(sql`
    select question_id as id, package_title as "packageTitle", by_ai as "byAi", subtest, topic_tag as topic, difficulty, question_text as text, figure, explanation, options,
      selected_option_id as selected, score, times_wrong as "timesWrong", tries, fixed from civitas.mistakes()`)]);

export type RetryQuestion = { id: string; subtest: Subtest; topic: string; text: string; figure: Figure | null; options: { id: string; label: string; text: string; figure: Shape[] | null }[] };

export const ROUND = 10;
/** The next questions to try again, longest ago first. The key stays on the server until each one is answered. */
export const loadRound = (user: Actor, subtest: Subtest | null): Promise<RetryQuestion[]> =>
  asUser(user, async (tx) => (await tx.execute<Pick<Mistake, "id" | "subtest" | "topic" | "text" | "figure" | "options">>(sql`
    select question_id as id, subtest, topic_tag as topic, question_text as text, figure, options from civitas.mistakes()
    where not fixed ${subtest ? sql`and subtest = ${subtest}` : sql``} order by answered_at, question_id limit ${ROUND}`))
    .map(({ id, subtest, topic, text, figure, options }) => ({ id, subtest, topic, text, figure, options: options.map((o) => ({ id: o.id, label: o.label, text: o.text, figure: o.figure })) })));

export type RetryResult = { score: number; fixed: boolean; explanation: string; points: Record<string, number> };

/** Answers one question from the bank. The reply carries its key, which the person may see: the exam is over. */
export async function retryMistake(user: Actor, questionId: string, optionId: string): Promise<RetryResult> {
  const [mistake] = await asUser(user, (tx) => tx.execute<Pick<Mistake, "subtest" | "options" | "explanation">>(sql`select subtest, options, explanation from civitas.mistakes() where question_id = ${questionId}`));
  if (!mistake) throw new AppError(404, "NOT_IN_BANK", "Soal ini tidak ada di bank kesalahanmu, atau paketnya sedang kamu kerjakan.");
  const option = mistake.options.find((o) => o.id === optionId);
  if (!option) throw new AppError(422, "WRONG_OPTION", "Jawaban ini bukan pilihan dari soalnya.");
  await asServer((tx) => tx.execute(sql`
    insert into civitas.mistake_retries as m (user_id, session_key, question_id, option_id) values (${idOf(user)}, ${sessionOf(user)}, ${questionId}, ${optionId})
    on conflict (user_id, coalesce(session_key, ''), question_id) do update set option_id = excluded.option_id, tries = m.tries + 1, answered_at = now()`));
  return { score: option.score, fixed: option.score >= (mistake.subtest === "TKP" ? 4 : 5), explanation: mistake.explanation, points: Object.fromEntries(mistake.options.map((o) => [o.id, o.score])) };
}
