import type { Subtest } from "../bank/types";

export type Scores = { twk: number; tiu: number; tkp: number; skb: number };
export type PassingGrade = { twk: number; tiu: number; tkp: number };

/**
 * Adds up an exam. The points are the option's own: 5 or 0 in TWK, TIU and SKB, 1 to 5 in TKP. A question without an
 * answer is worth nothing, in TKP too.
 */
export function scoreExam(answers: readonly { subtest: Subtest; points: number | null }[]): Scores & { total: number } {
  const scores: Scores = { twk: 0, tiu: 0, tkp: 0, skb: 0 };
  for (const { subtest, points } of answers) scores[subtest.toLowerCase() as keyof Scores] += points ?? 0;
  return { ...scores, total: scores.twk + scores.tiu + scores.tkp + scores.skb };
}

/** All three at once. A high total does not make up for one subtest below its limit. */
export const meetsPassingGrade = (scores: PassingGrade, limit: PassingGrade) => scores.twk >= limit.twk && scores.tiu >= limit.tiu && scores.tkp >= limit.tkp;

/** At most three times the quota goes on to SKB. */
export const skbSlots = (quota: number) => quota * 3;
