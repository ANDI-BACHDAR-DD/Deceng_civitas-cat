import { MockLanguageModelV4 } from "ai/test";
import { sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { PACKAGES, topicsOf } from "@/lib/bank";
import { ensureBank } from "@/lib/bank/load";
import type { Question } from "@/lib/bank/types";
import { asUser } from "@/lib/db/client";
import { countQuestions, seedDemo } from "@/lib/demo/seed";
import { loadRoom, startExam, submitExam } from "@/lib/exam/engine";
import { loadReview, loadTopics } from "@/lib/exam/results";
import { analyse, isSlow, topicToDrill } from "@/lib/practice/analysis";
import { diagnose, factsOf, savedDiagnosis, withoutNumbers } from "@/lib/practice/diagnose";
import type { Diagnosis } from "@/lib/practice/diagnosis-schema";
import { drillFor, faultOf, overlap } from "@/lib/practice/drill";
import { loadMistakes, loadRound, retryMistake } from "@/lib/practice/mistakes";
import { admin, DENIED, failsWith, signUp } from "./support/fixtures";

const mini = PACKAGES.find((p) => p.isFree && !p.isRanked)!;
const best = (q: Question) => q.options.find((o) => o.score === 5)!.id;
const worst = (q: Question) => q.options.find((o) => o.score < 2)!.id;
const refused = (promise: Promise<unknown>) => promise.then(() => "accepted", (e: { code?: string }) => e.code);
const real = (id: string) => ({ id, session: null, isDemo: false });

/** A model that answers from a list, or with what a function makes of the question it was asked. */
type Reply = object | ((prompt: string) => object);
function model(...replies: Reply[]) {
  const queue = [...replies];
  return new MockLanguageModelV4({ doGenerate: async (options) => {
    const reply = queue.length > 1 ? queue.shift()! : queue[0]!;
    const text = JSON.stringify(typeof reply === "function" ? (reply as (p: string) => object)(JSON.stringify(options.prompt)) : reply);
    return { content: [{ type: "text", text }], finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] };
  } });
}
/** A finished short tryout in which the given questions were answered right and the rest wrong. */
async function sit(user: Parameters<typeof startExam>[0], right: (q: Question) => boolean, pack = mini) {
  const { attemptId } = await startExam(user, pack.id);
  await submitExam(user, attemptId, { tabSwitches: 0, answers: pack.questions.map((q) => ({ questionId: q.id, optionId: right(q) ? best(q) : worst(q), flagged: false, seconds: 30 })) });
  return attemptId;
}

beforeAll(async () => { await ensureBank(); });

describe("the analysis by topic", () => {
  const q = (topic: string, score: number, seconds = 60, selected: string | null = "x") => ({ subtest: "TIU" as const, topic, score, seconds, selected });

  test("adds up points, time and empty answers, worst topic first", () => {
    const list = analyse([q("Silogisme", 5, 40), q("Silogisme", 0, 80), q("Figural", 0, 90, null), q("Berhitung", 5, 30)]);
    expect(list.map((t) => t.topic)).toEqual(["Figural", "Silogisme", "Berhitung"]);
    expect(list[1]).toEqual({ subtest: "TIU", topic: "Silogisme", questions: 2, points: 5, max: 10, share: 50, seconds: 60, empty: 0 });
    expect(list[0]!.empty).toBe(1);
  });

  test("practises the weakest topic that can be put in words, and nothing after a perfect exam", () => {
    expect(topicToDrill(analyse([q("Figural", 0), q("Silogisme", 0), q("Silogisme", 5)]))?.topic).toBe("Silogisme");
    expect(topicToDrill(analyse([q("Silogisme", 5)]))).toBeNull();
  });

  test("slow means half as long again as the exam allows", () => {
    expect(isSlow(81, 100, 110)).toBe(false);
    expect(isSlow(82, 100, 110)).toBe(true);
  });

  test("compares with the same package the time before", async () => {
    const user = await signUp();
    const first = await sit(user, () => false);
    const second = await sit(user, () => true);
    expect((await loadReview(user, first))!.earlier).toEqual([]);
    const { earlier } = (await loadReview(user, second))!;
    expect(earlier).toHaveLength(new Set(mini.questions.map((x) => `${x.subtest}${x.topic}`)).size);
    expect(earlier.filter((t) => t.subtest !== "TKP").every((t) => t.share === 0)).toBe(true);
  });
});

describe("the diagnosis", () => {
  const good = (topic: string): Diagnosis => ({
    summary: "Kamu kuat di wawasan kebangsaan. Nilai penalaranmu masih tertinggal.", habit: "Kerjakan dulu soal yang kamu kuasai.",
    priorities: [{ topic, problem: "Mungkin kamu menebak karena waktunya habis.", practice: "Kerjakan soal dari yang paling mudah." }],
  });

  test("tells the AI totals by topic, and nothing about the person", async () => {
    const id = await signUp({ name: "Siti Rahasia" });
    const attempt = await sit(id, (x) => x.subtest === "TWK");
    const ai = model(good("Silogisme"));
    expect(await diagnose(real(id), attempt, "1", () => [ai])).toMatchObject({ priorities: [{ topic: "Silogisme" }] });
    const sent = JSON.stringify(ai.doGenerateCalls[0]!.prompt);
    expect(sent).not.toContain("Rahasia");
    expect(sent).not.toContain("example.com");
    expect(sent).not.toContain(id);
    expect(sent).toContain("Silogisme");
  });

  test("is asked for once and kept with the exam", async () => {
    const id = await signUp();
    const attempt = await sit(id, (x) => x.subtest === "TKP");
    const ai = model(good("Silogisme"));
    await diagnose(real(id), attempt, "1", () => [ai]);
    await diagnose(real(id), attempt, "1", () => [ai]);
    expect(ai.doGenerateCalls).toHaveLength(1);
    expect(await savedDiagnosis(real(id), (await loadReview(id, attempt))!)).toMatchObject(good("Silogisme"));
  });

  test("leaves out numbers and topics that nobody can vouch for", async () => {
    expect(withoutNumbers("Pelajari UUD 1945. Kamu butuh 40 poin lagi. Mulai besok.")).toBe("Pelajari UUD 1945. Mulai besok.");
    const id = await signUp();
    const attempt = await sit(id, () => true);
    await submitExam(id, attempt);
    const invented = { ...good("Silogisme"), priorities: [...good("Fisika Kuantum").priorities, ...good("Silogisme").priorities, ...good("Silogisme").priorities] };
    expect((await diagnose(real(id), attempt, "1", () => [model(invented)])).priorities.map((p) => p.topic)).toEqual(["Silogisme"]);
    const other = await signUp();
    const second = await sit(other, () => true);
    expect(await refused(diagnose(real(other), second, "1", () => [model(good("Fisika Kuantum"))]))).toBe("AI_BAD_OUTPUT");
  });

  test("a second model takes over when the first one answers nonsense", async () => {
    const id = await signUp();
    const attempt = await sit(id, () => true);
    const [bad, fine] = [model({ nothing: true }), model(good("Silogisme"))];
    await diagnose(real(id), attempt, "1", () => [bad, fine]);
    expect([bad.doGenerateCalls.length, fine.doGenerateCalls.length]).toEqual([1, 1]);
  });

  test("only for the owner of the exam", async () => {
    const [owner, other] = [await signUp(), await signUp()];
    const attempt = await sit(owner, () => true);
    expect(await refused(diagnose(real(other), attempt, "1", () => [model(good("Silogisme"))]))).toBe("NO_EXAM");
  });

  test("the prepared demo exams are asked about once for all visitors, and it survives being put back", async () => {
    const id = await signUp({ demo: true });
    await seedDemo({ userId: id });
    const visitor = (session: string) => ({ id, session, isDemo: true });
    const [exam] = await admin`select id from civitas.exam_attempts where user_id = ${id} order by submitted_at desc limit 1`;
    const ai = model(good("Silogisme"));
    await diagnose(visitor("a"), exam!.id as string, "1", () => [ai]);
    await seedDemo({ userId: id });
    await diagnose(visitor("b"), exam!.id as string, "2", () => [ai]);
    expect(ai.doGenerateCalls).toHaveLength(1);
    expect(factsOf((await loadReview(visitor("a"), exam!.id as string))!).topics.length).toBeGreaterThan(15);
  });
});

describe("the mistake bank", () => {
  test("holds what lost points: 0 in TWK and TIU, below 4 in TKP", async () => {
    const user = await signUp();
    const tkp = mini.questions.filter((q) => q.subtest === "TKP");
    const { attemptId } = await startExam(user, mini.id);
    await submitExam(user, attemptId, { tabSwitches: 0, answers: [
      ...mini.questions.filter((q) => q.subtest !== "TKP").map((q) => ({ questionId: q.id, optionId: best(q), flagged: false, seconds: 5 })),
      ...tkp.map((q, i) => ({ questionId: q.id, optionId: q.options.find((o) => o.score === (i % 5) + 1)!.id, flagged: false, seconds: 5 })),
    ] });
    const bank = await loadMistakes(user);
    expect(bank.map((m) => m.score).sort()).toEqual(tkp.map((_, i) => (i % 5) + 1).filter((s) => s < 4).sort());
    expect(bank.every((m) => m.subtest === "TKP" && !m.fixed && m.explanation && m.options.length === 5)).toBe(true);
  });

  test("a right answer takes a question off the list, a wrong one puts it back", async () => {
    const user = await signUp();
    await sit(user, () => false);
    const q = mini.questions[0]!;
    const find = async () => (await loadMistakes(user)).find((m) => m.id === q.id)!;
    expect((await find()).fixed).toBe(false);
    expect(await retryMistake(user, q.id, best(q))).toMatchObject({ score: 5, fixed: true, explanation: q.why });
    expect(await find()).toMatchObject({ fixed: true, tries: 1, timesWrong: 1 });
    await retryMistake(user, q.id, worst(q));
    expect(await find()).toMatchObject({ fixed: false, tries: 2 });
    // A later exam counts too, in both directions.
    await sit(user, () => true);
    expect(await find()).toMatchObject({ fixed: true, timesWrong: 1 });
  });

  test("a round shows ten questions without their key, longest ago first", async () => {
    const user = await signUp();
    await sit(user, () => false);
    const round = await loadRound(user, null);
    expect(round).toHaveLength(10);
    expect(JSON.stringify(round)).not.toMatch(/score|explanation/);
    await retryMistake(user, round[0]!.id, worst(mini.questions.find((q) => q.id === round[0]!.id)!));
    expect((await loadRound(user, null)).map((q) => q.id)).not.toContain(round[0]!.id);
    expect((await loadRound(user, "TIU")).every((q) => q.subtest === "TIU")).toBe(true);
  });

  test("gives no key away: not to others, not during an exam, not for questions never seen", async () => {
    const [user, other] = [await signUp(), await signUp()];
    await sit(user, () => false);
    const q = mini.questions[0]!;
    expect(await refused(retryMistake(other, q.id, best(q)))).toBe("NOT_IN_BANK");
    expect(await refused(retryMistake(user, PACKAGES[0]!.questions[0]!.id, best(PACKAGES[0]!.questions[0]!)))).toBe("NOT_IN_BANK");
    expect(await refused(retryMistake(user, q.id, best(mini.questions[1]!)))).toBe("WRONG_OPTION");
    const { attemptId } = await startExam(user, mini.id);
    expect(await loadMistakes(user)).toEqual([]);
    expect(await refused(retryMistake(user, q.id, best(q)))).toBe("NOT_IN_BANK");
    await submitExam(user, attemptId);
    expect(await loadMistakes(user)).toHaveLength(22);
    expect(await failsWith(asUser(user, (tx) => tx.execute(sql`insert into civitas.mistake_retries (user_id, question_id, option_id) values (${user}, ${q.id}, ${best(q)})`)))).toBe(DENIED);
  });

  test("demo visitors repair their own copy", async () => {
    const id = await signUp({ demo: true });
    await seedDemo({ userId: id });
    const [a, b] = [{ id, session: "a" }, { id, session: "b" }];
    const [question] = await loadRound(a, "TIU");
    const q = PACKAGES.flatMap((p) => p.questions).find((x) => x.id === question!.id)!;
    await retryMistake(a, q.id, best(q));
    const fixed = async (who: typeof a) => (await loadMistakes(who)).find((m) => m.id === q.id)!.fixed;
    expect([await fixed(a), await fixed(b)]).toEqual([true, false]);
  });
});

describe("practice sets by the AI", () => {
  const TOPIC = "Silogisme";
  const written = (n: number, tag = "") => ({ text: `Semua pegawai kantor nomor ${n}${tag} hadir pada rapat ${["pagi", "siang", "sore", "malam", "subuh", "petang", "dini", "senja"][n % 8]}. Simpulan yang tepat adalah ....`, options: [`benar ${n}`, `keliru satu ${n}`, `keliru dua ${n}`, `keliru tiga ${n}`, `keliru empat ${n}`], why: "Pernyataan pertama berlaku untuk semua pegawai di kantor itu.", level: "MEDIUM" });
  // Little wording in common, or the similarity check would drop them.
  const varied = (tag: string) => ({ questions: ["Beras gudang Bulog disalurkan", "Kapal nelayan Cilacap berlayar", "Guru honorer Sleman mengajar", "Dokter puskesmas Wates bertugas", "Arsip kelurahan Bantul dipindai", "Petani bawang Brebes memanen", "Sopir bus Damri beristirahat", "Penenun lurik Klaten berproduksi"].map((s, i) => ({ ...written(i, tag), text: `${s} ${tag}. Simpulan ${i} manakah?` })) });
  /** Reads the test it is given and picks the option that starts with "benar", except for the numbers listed. */
  const solver = (disagree: number[] = [], unsound: number[] = []) => (prompt: string) => {
    const user = (JSON.parse(prompt) as { role: string; content: { text: string }[] }[]).find((m) => m.role === "user")!.content[0]!.text;
    return { answers: user.split("\n\n").slice(1).map((block) => {
      const number = Number(block.match(/^(\d+)\./)![1]);
      const right = block.match(/^([A-E])\. benar/m)![1]!;
      return { number, sound: !unsound.includes(number), best: disagree.includes(number) ? (right === "A" ? "B" : "A") : right };
    }) };
  };
  const vip = async () => { const id = await signUp(); await admin`update civitas.profiles set is_pro = true where id = ${id}`; return real(id); };
  const contents = (slug: string) => admin`select q.question_text as text, (select count(*)::int from civitas.question_options o where o.question_id = q.id) as options, q.topic_tag as topic from civitas.questions q join civitas.exam_packages p on p.id = q.package_id where p.slug = ${slug} order by q.order_number`;

  beforeEach(async () => {
    await admin`delete from civitas.exam_attempts where package_id in (select id from civitas.exam_packages where category = 'REMEDIAL')`;
    await admin`delete from civitas.exam_packages where category = 'REMEDIAL'`;
    await admin`delete from civitas_private.rate_limits`;
  });

  test("only questions the AI answers the same way without the key are kept", async () => {
    const user = await vip();
    const ai = model(varied("satu"), solver([1, 2], [3]));
    const { slug, fresh } = await drillFor(user, "TIU", TOPIC, "1", () => [ai]);
    expect(fresh).toBe(true);
    const set = await contents(slug);
    expect(set).toHaveLength(5);
    expect(set.every((q) => q.options === 5 && q.topic === TOPIC)).toBe(true);
    expect(set.map((q) => q.text as string).filter((t) => /Bulog|Cilacap|Sleman/.test(t))).toEqual([]);
    // The solver was shown no key: neither the explanation nor which option came first.
    const asked = JSON.stringify(ai.doGenerateCalls[1]!.prompt);
    expect(asked).not.toContain("berlaku untuk semua");
    expect(asked).not.toMatch(/score|kunci/);
  });

  test("a set the AI cannot solve is thrown away", async () => {
    expect(await refused(drillFor(await vip(), "TIU", TOPIC, "1", () => [model(varied("dua"), solver([1, 2, 3], [4, 5, 6]))]))).toBe("DRILL_UNUSABLE");
    expect(await admin`select 1 from civitas.exam_packages where category = 'REMEDIAL'`).toHaveLength(0);
  });

  test("faults that code can see are found without asking the AI", () => {
    const fine = written(1);
    expect(faultOf(fine as never, [])).toBeNull();
    const change = (c: object) => faultOf({ ...fine, ...c } as never, []);
    expect(change({ options: ["a", "a.", "c", "d", "e"] })).toBe("same option twice");
    expect(change({ options: ["Semua benar", "b", "c", "d", "e"] })).toBe("all or none");
    expect(change({ why: "Karena itu pilihan B yang paling tepat." })).toBe("names a letter");
    expect(change({ why: "Jawaban Anda sebaiknya mengutamakan warga." })).toBeNull();
    expect(change({ text: "**Tebal** sekali pertanyaannya, bukan?" })).toBe("markup");
    expect(faultOf(fine as never, [fine.text])).toBe("too similar");
    expect(overlap("satu dua tiga", "satu dua empat")).toBe(0.5);
  });

  test("the bank itself passes the same checks", () => {
    for (const q of PACKAGES.flatMap((p) => p.questions).filter((q) => !q.figure && !q.options.some((o) => o.figure))) {
      const fault = faultOf({ text: q.text, options: q.options.map((o) => o.text), why: q.why, level: q.level } as never, []);
      expect(fault === null || fault === "length" ? null : `${q.text}: ${fault}`).toBeNull();
    }
  });

  test("is taken like any exam, counts for its topic, and is never handed out twice", async () => {
    const [user, second] = [await vip(), await vip()];
    const ai = model(varied("tiga"), solver(), varied("empat"), solver());
    const { slug } = await drillFor(user, "TIU", TOPIC, "1", () => [ai]);
    // Not taken yet, so the same one again, without another request. Someone else gets it too.
    expect(await drillFor(user, "TIU", TOPIC, "1", () => [ai])).toEqual({ slug, fresh: false });
    expect(await drillFor(second, "TIU", TOPIC, "1", () => [ai])).toEqual({ slug, fresh: false });
    expect(ai.doGenerateCalls).toHaveLength(2);
    const [pack] = await admin`select id from civitas.exam_packages where slug = ${slug}`;
    const { attemptId } = await startExam(user, pack!.id as string);
    const room = await loadRoom(user, attemptId);
    if (!room || room === "over") throw new Error("The room should be open");
    const right = room.questions.map((q) => ({ questionId: q.id, optionId: q.options.find((o) => o.text.startsWith("benar"))!.id, flagged: false, seconds: 9 }));
    await submitExam(user, attemptId, { tabSwitches: 0, answers: right });
    const review = (await loadReview(user, attemptId))!;
    expect([review.total, review.attempt.scoreTiu, review.standing]).toEqual([25, 25, null]);
    expect((await loadTopics(user)).find((t) => t.topic === TOPIC)).toMatchObject({ points: 25, max: 25 });
    const next = await drillFor(user, "TIU", TOPIC, "1", () => [ai]);
    expect(next.fresh).toBe(true);
    expect(next.slug).not.toBe(slug);
    // The health check counts the bank, not what the AI adds.
    expect(await countQuestions()).toBe(152);
  });

  test("is for VIP members, and for topics that exist and need no drawing", async () => {
    const free = real(await signUp());
    const ai = model(varied("lima"), solver());
    expect(await refused(drillFor(free, "TIU", TOPIC, "1", () => [ai]))).toBe("VIP_ONLY");
    const user = await vip();
    expect(await refused(drillFor(user, "TIU", "Figural", "1", () => [ai]))).toBe("NO_TOPIC");
    expect(await refused(drillFor(user, "TWK", TOPIC, "1", () => [ai]))).toBe("NO_TOPIC");
    expect(ai.doGenerateCalls).toHaveLength(0);
    const { slug } = await drillFor(user, "TIU", TOPIC, "1", () => [ai]);
    const [pack] = await admin`select id from civitas.exam_packages where slug = ${slug}`;
    expect(await refused(startExam(free.id, pack!.id as string))).toBe("VIP_ONLY");
    expect(topicsOf("TKP")).toContain("Pelayanan Publik");
  });

  test("the database refuses a practice set without a topic, and a topic on any other package", async () => {
    expect(await failsWith(admin`update civitas.exam_packages set drill_topic = 'X topik', drill_subtest = 'TIU' where id = ${mini.id}`)).toBe("23514");
    expect(await failsWith(admin`insert into civitas.exam_packages (id, slug, title, category, duration_minutes, total_questions) values (gen_random_uuid(), 'tanpa-topik', 'x', 'REMEDIAL', 5, 5)`)).toBe("23514");
  });
});
