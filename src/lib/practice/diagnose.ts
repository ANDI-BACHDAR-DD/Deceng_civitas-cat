import "server-only";
import { createHash } from "node:crypto";
import type { LanguageModel } from "ai";
import { eq, sql } from "drizzle-orm";
import { askAi, geminiModels } from "../ai";
import type { User } from "../auth";
import { asServer } from "../db/client";
import { examAttempts } from "../db/schema";
import { AppError } from "../errors";
import { loadReview } from "../exam/results";
import { rateLimit } from "../rate-limit";
import { analyse } from "./analysis";
import { diagnosisSchema, type Diagnosis } from "./diagnosis-schema";

/** Raise it when the instructions or the schema change, so the remembered demo diagnoses are made again. */
const VERSION = 1;

const SYSTEM = `You are a study coach for the Indonesian civil service exam (SKD: TWK, TIU, TKP; and SKB). You get one candidate's result, already added up by topic, and explain what to work on.

- Write in Indonesian, to the candidate, with "kamu". Plain, short sentences. Friendly and direct, no flattery and no exclamation marks.
- Use only what the data shows. You have not seen the questions or the answers, so say "mungkin" when you name a cause.
- Do not write any numbers. The page shows them next to your text. "UUD 1945" is the only exception.
- Do not promise a result, and do not say whether the candidate will pass the selection.
- Choose the topics where practice gains most: many lost points come first. In TWK, TIU and SKB an answer is worth 5 or 0. In TKP every answer is worth 1 to 5, so a low share there means choosing the second or third best attitude.
- A topic answered fast with few points suggests guessing. A slow topic takes time away from the others.`;

type Review = NonNullable<Awaited<ReturnType<typeof loadReview>>>;

/** Only totals by topic. No name, no email, no formation: nothing in it says whose result it is. */
export function factsOf({ attempt, pack, questions }: Pick<Review, "attempt" | "pack" | "questions">) {
  return {
    exam: { questions: questions.length, minutes: pack.durationMinutes, secondsPerQuestion: Math.round((pack.durationMinutes * 60) / questions.length), ranOutOfTime: attempt.status === "EXPIRED" || attempt.submittedAt!.getTime() >= attempt.expiresAt.getTime() - 1000 },
    ...(pack.passingGradeTwk !== null && { scores: { TWK: { score: attempt.scoreTwk, needed: pack.passingGradeTwk }, TIU: { score: attempt.scoreTiu, needed: pack.passingGradeTiu }, TKP: { score: attempt.scoreTkp, needed: pack.passingGradeTkp } } }),
    topics: analyse(questions).map(({ subtest, topic, questions: count, points, max, share, seconds, empty }) => ({ subtest, topic, questions: count, points, maxPoints: max, percent: share, averageSeconds: seconds, leftEmpty: empty })),
  };
}
const keyOf = (facts: unknown) => createHash("sha256").update(JSON.stringify([VERSION, facts])).digest("hex");

/** Sentences with a number the model was told not to write are taken out: nobody has checked it. */
export const withoutNumbers = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => !/\d/.test(s.replace(/UUD( NRI)?( Tahun)? 1945/g, ""))).join(" ").trim();

function tidy(answer: Diagnosis, topics: readonly string[]): Diagnosis {
  const seen = new Set<string>();
  const result = {
    summary: withoutNumbers(answer.summary), habit: withoutNumbers(answer.habit),
    priorities: answer.priorities.map((p) => ({ topic: p.topic.trim(), problem: withoutNumbers(p.problem), practice: withoutNumbers(p.practice) }))
      .filter((p) => topics.includes(p.topic) && p.problem && p.practice && !seen.has(p.topic) && seen.add(p.topic)),
  };
  if (!result.summary || !result.priorities.length) throw new AppError(502, "AI_BAD_OUTPUT", "AI tidak memberi jawaban yang bisa dipakai. Coba lagi.");
  return result;
}

/** A diagnosis made earlier, or null. The demo's prepared exams are put back all the time, so theirs are kept by content. */
export async function savedDiagnosis(user: Pick<User, "isDemo">, review: Review): Promise<Diagnosis | null> {
  if (!user.isDemo) return review.attempt.aiDiagnostic;
  const [row] = await asServer((tx) => tx.execute<{ diagnosis: unknown }>(sql`select diagnosis from civitas_private.demo_diagnoses where key = ${keyOf(factsOf(review))}`));
  return diagnosisSchema.safeParse(row?.diagnosis).data ?? null;
}

export async function diagnose(user: Pick<User, "id" | "session" | "isDemo">, attemptId: string, ip: string, models: () => LanguageModel[] = geminiModels): Promise<Diagnosis> {
  const review = await loadReview(user, attemptId);
  if (!review) throw new AppError(404, "NO_EXAM", "Hasil ini tidak ditemukan.");
  if (!review.questions.length) throw new AppError(409, "REVIEW_CLOSED", "Kamu sedang mengerjakan paket yang sama. Selesaikan dulu ujian itu.");
  const known = await savedDiagnosis(user, review);
  if (known) return known;
  const facts = factsOf(review);
  if (facts.topics.every((t) => t.points === 0)) throw new AppError(422, "NOTHING_TO_READ", "Belum ada jawaban yang bernilai, jadi belum ada yang bisa dianalisis. Kerjakan dulu tryout-nya.");
  const list = models();
  await rateLimit("ai-diagnose", `${user.id}:${user.session ?? ""}:${ip}`, 10, 3600);
  await rateLimit("ai-diagnose", "everyone", 200, 86_400);
  const answer = await askAi(list, { task: "diagnose", schema: diagnosisSchema, system: SYSTEM, content: JSON.stringify(facts), deadlineMs: 45_000, patienceMs: 20_000, thinking: "low", temperature: 0.3 });
  const diagnosis = tidy(answer, facts.topics.map((t) => t.topic));
  await asServer(async (tx) => {
    if (user.isDemo) await tx.execute(sql`insert into civitas_private.demo_diagnoses (key, diagnosis) values (${keyOf(facts)}, ${JSON.stringify(diagnosis)}::jsonb) on conflict (key) do nothing`);
    // loadReview() has read this row as the person, so it is theirs.
    else await tx.update(examAttempts).set({ aiDiagnostic: diagnosis }).where(eq(examAttempts.id, attemptId));
  });
  return diagnosis;
}
