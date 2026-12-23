import "server-only";
import { randomBytes } from "node:crypto";
import type { LanguageModel } from "ai";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { askAi, geminiModels } from "../ai";
import type { User } from "../auth";
import { pack, PACKAGES, topicsOf } from "../bank/index";
import { writePackages } from "../bank/load";
import type { Draft, Package, Subtest } from "../bank/types";
import { asServer, sessionOf, type Tx } from "../db/client";
import { AppError } from "../errors";
import { SUBTEST_NAME } from "../labels";
import { log } from "../log";
import { rateLimit } from "../rate-limit";
import { canDrill } from "./analysis";

export const DRILL_SIZE = 5;
/** More than needed, because some will not survive the checks. */
const ASKED = 8;
/** Below this, a set is not worth starting an exam for. */
const ENOUGH = 3;
const MINUTES: Record<Subtest, number> = { TWK: 5, TIU: 8, TKP: 6, SKB: 6 };

// Writing ----------------------------------------------------------------------------------------------------------

const drafts = z.object({
  questions: z.array(z.object({
    text: z.string().describe("The question, in Indonesian. Several short lines are allowed."),
    options: z.array(z.string()).min(5).max(5).describe("Five options. In TWK, TIU and SKB: the only right one first, then four wrong ones. In TKP: from the best attitude (5 points) down to the weakest (1 point)."),
    why: z.string().describe("Why the best option is best, in one to three sentences. For arithmetic, the working."),
    level: z.enum(["EASY", "MEDIUM", "HOTS"]),
  })).min(1).max(12),
});
type Written = z.infer<typeof drafts>["questions"][number];

const WRITER = `You write practice questions for the Indonesian civil service exam. Everything is in formal, natural Indonesian.

- Write new questions. The examples show the style and the difficulty. Do not copy or lightly change them, and never repeat a question from a real exam.
- Questions must be answerable from the text alone or from well-known, stable facts. Leave out anything you are not completely sure of: article numbers, dates, names of regulations that may have changed.
- In TWK, TIU and SKB exactly one option is right, and the other four are clearly wrong for someone who knows the subject, but tempting for someone who does not.
- In TKP all five options are acceptable behaviour of different quality. No option may be absurd or illegal.
- Work out every calculation, series and syllogism step by step before you write the options.
- The best option must not stand out by being the longest or the most detailed.
- The options get shuffled. Never refer to them by letter or position, and never write "semua benar" or "tidak ada yang benar".
- Text only: no pictures, tables, Markdown or LaTeX. Decimal comma, dot for thousands, as in Indonesian.`;

const words = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []);
/** How much of the wording two questions share, 0 to 1. */
export function overlap(a: string, b: string): number {
  const [x, y] = [words(a), words(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / (x.size + y.size - shared || 1);
}

/** What code can tell about a question without knowing the subject. Returns the reason it is no good, or null. */
export function faultOf(q: Written, others: readonly string[]): string | null {
  const plain = q.options.map((o) => o.trim().toLowerCase().replace(/[.\s]+$/, ""));
  if (q.text.trim().length < 15 || q.text.length > 1200 || q.why.trim().length < 15 || q.why.length > 1200) return "length";
  if (plain.some((o) => !o || o.length > 300)) return "option length";
  if (new Set(plain).size !== 5) return "same option twice";
  if (plain.some((o) => /\b(semua|seluruh)(nya| jawaban| pilihan)?( di atas)? (benar|salah|tepat)\b|tidak ada (jawaban )?yang (benar|tepat)/.test(o))) return "all or none";
  if (/\b(pilihan|opsi|jawaban|option)\s+\(?[A-E]\)?(?![\p{L}])/u.test(`${q.text} ${q.why}`)) return "names a letter";
  if (plain.some((o) => /^\(?[a-e][.)]\s/.test(o))) return "lettered options";
  if (/[*_`#]{2,}|\$[^$]+\$|\\\w+/.test([q.text, q.why, ...q.options].join(" "))) return "markup";
  if (others.some((o) => overlap(o, q.text) > 0.6)) return "too similar";
  return null;
}

// Checking ---------------------------------------------------------------------------------------------------------

const LABELS = ["A", "B", "C", "D", "E"] as const;
const solutions = z.object({ answers: z.array(z.object({
  number: z.number().int(),
  sound: z.boolean().describe("false when no option is right, when more than one is, or when the question cannot be answered as written"),
  best: z.enum(LABELS),
})).max(12) });

const SOLVER = `You take a test for the Indonesian civil service exam, to find out whether its questions are any good. Nobody has told you the answers.

- Solve every question yourself, step by step, before you choose.
- In TWK, TIU and SKB exactly one option must be right. If none is, or two could be, the question is not sound.
- In TKP choose the attitude that serves the public, integrity and the team best. The question is sound when one option is clearly the best.
- Be strict. A question you have doubts about is not sound.`;

/**
 * Has the AI take its own test without the key. A question stays only when the answer agrees with the one it was written
 * with. The solver sees shuffled options, so it cannot learn the key from their order.
 */
async function solve(models: LanguageModel[], candidates: Package, subtest: Subtest): Promise<Set<number>> {
  const test = candidates.questions.map((q) => `${q.order}. ${q.text}\n${q.options.map((o) => `${o.label}. ${o.text}`).join("\n")}`).join("\n\n");
  const { answers } = await askAi(models, { task: "drill-solve", schema: solutions, system: SOLVER, content: `Subtest: ${subtest} (${SUBTEST_NAME[subtest]})\n\n${test}`, deadlineMs: 45_000, patienceMs: 28_000, thinking: "medium" });
  return new Set(answers.filter((a) => a.sound && candidates.questions.find((q) => q.order === a.number)?.options.find((o) => o.label === a.best)?.score === 5).map((a) => a.number));
}

// Together ---------------------------------------------------------------------------------------------------------

const setOf = (subtest: Subtest, topic: string, list: Draft[]): Package => ({
  ...pack({ slug: `latihan-${randomBytes(8).toString("hex")}`, title: `Latihan AI: ${topic}`, category: "REMEDIAL", minutes: MINUTES[subtest], isFree: false, isRanked: false, passing: null,
    description: `${list.length} soal ${topic} yang ditulis AI, lalu dikerjakan ulang oleh AI tanpa kunci. Hanya soal dengan jawaban yang cocok yang dipakai.` }, { [subtest]: list }),
  drill: { subtest, topic },
});

/** Writes a set and checks it. Nothing in the request says who asked. */
export async function writeDrill(models: LanguageModel[], subtest: Subtest, topic: string, known: readonly string[]): Promise<Package> {
  const examples = PACKAGES.flatMap((p) => p.questions).filter((q) => q.subtest === subtest && q.topic === topic).slice(0, 3)
    .map((q) => ({ text: q.text, options: q.options.toSorted((a, b) => b.score - a.score).map((o) => o.text), why: q.why, level: q.level }));
  const { questions } = await askAi(models, {
    task: "drill-write", schema: drafts, system: WRITER, deadlineMs: 60_000, patienceMs: 40_000, thinking: "low", temperature: 0.9,
    content: `Write ${ASKED} questions.\nSubtest: ${subtest} (${SUBTEST_NAME[subtest]})\nTopic: ${topic}\nMix the levels: some MEDIUM, some HOTS.\n\nExamples of the style:\n${JSON.stringify(examples)}${known.length ? `\n\nThese exist already. Write about something else:\n${known.slice(0, 20).map((t) => `- ${t.slice(0, 160)}`).join("\n")}` : ""}`,
  });

  const kept: Draft[] = [];
  const dropped: string[] = [];
  for (const q of questions) {
    const fault = faultOf(q, [...known, ...kept.map((k) => k.text)]);
    if (fault) dropped.push(fault);
    else kept.push({ topic, level: q.level, text: q.text.trim(), options: q.options.map((o) => o.trim()) as unknown as Draft["options"], why: q.why.trim() });
  }
  if (kept.length < ENOUGH) {
    log("warn", "drill.too_few_written", { subtest, topic, dropped });
    throw unusable();
  }
  const agreed = await solve(models, setOf(subtest, topic, kept), subtest);
  // Questions whose best option is not the longest come first, so the length gives nothing away.
  const longest = (d: Draft) => Number(d.options[0].length === Math.max(...d.options.map((o) => o.length)));
  const sound = kept.filter((_, i) => agreed.has(i + 1)).sort((a, b) => longest(a) - longest(b)).slice(0, DRILL_SIZE);
  log("info", "drill.written", { subtest, topic, asked: ASKED, written: questions.length, dropped, agreed: agreed.size, kept: sound.length });
  if (sound.length < ENOUGH) throw unusable();
  return setOf(subtest, topic, sound);
}
const unusable = () => new AppError(502, "DRILL_UNUSABLE", "Soal yang ditulis AI kali ini tidak lolos pemeriksaan. Coba sekali lagi.");

/** The newest checked set on this topic that the person has not taken. */
const unusedSet = async (tx: Tx, user: Pick<User, "id" | "session">, subtest: Subtest, topic: string) =>
  (await tx.execute<{ slug: string }>(sql`
    select slug from civitas.exam_packages p where category = 'REMEDIAL' and drill_subtest = ${subtest} and drill_topic = ${topic}
      and not exists (select from civitas.exam_attempts a where a.package_id = p.id and a.user_id = ${user.id} and a.session_key is not distinct from ${sessionOf(user)})
    order by created_at desc, id limit 1`))[0]?.slug;

/**
 * A practice set for one topic: one that others have used already, or a new one. Sets hold nothing personal, so sharing
 * them saves the free quota for topics that have none yet.
 */
export async function drillFor(user: Pick<User, "id" | "session">, subtest: Subtest, topic: string, ip: string, models: () => LanguageModel[] = geminiModels): Promise<{ slug: string; fresh: boolean }> {
  if (!topicsOf(subtest).includes(topic) || !canDrill(topic)) throw new AppError(422, "NO_TOPIC", "Latihan untuk topik ini belum bisa dibuat. Pilih topik lain.");
  const found = await asServer(async (tx) => {
    const [row] = await tx.execute<{ vip: boolean }>(sql`select civitas_private.is_vip(${user.id}, ${sessionOf(user)}) as vip`);
    if (!row!.vip) throw new AppError(403, "VIP_ONLY", "Latihan AI hanya untuk anggota VIP.");
    return unusedSet(tx, user, subtest, topic);
  });
  if (found) return { slug: found, fresh: false };

  const list = models();
  await rateLimit("ai-drill", `${user.id}:${user.session ?? ""}:${ip}`, 6, 3600);
  await rateLimit("ai-drill", "everyone", 60, 86_400);
  const known = await asServer((tx) => tx.execute<{ text: string }>(sql`select question_text as text from civitas.questions where subtest = ${subtest} and topic_tag = ${topic} order by md5(id::text)`));
  const set = await writeDrill(list, subtest, topic, known.map((r) => r.text));
  await asServer((tx) => writePackages(tx, [set]));
  return { slug: set.slug, fresh: true };
}
