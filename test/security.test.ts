import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { ensureBank } from "@/lib/bank/load";
import { PACKAGES } from "@/lib/bank";
import { asServer, asUser } from "@/lib/db/client";
import { attemptAnswers, examAttempts, examPackages, formations, payments, profiles, questionOptions, questions } from "@/lib/db/schema";
import { seedDemo } from "@/lib/demo/seed";
import { admin, DENIED, failsWith, signUp } from "./support/fixtures";

const [full, mini, skb] = PACKAGES as [(typeof PACKAGES)[0], (typeof PACKAGES)[0], (typeof PACKAGES)[0]];
let demo: string;
let stranger: string;
const start = (userId: string, packageId: string) => asServer((tx) => tx.insert(examAttempts).values({ userId, packageId, expiresAt: new Date(Date.now() + 60_000) }).returning({ id: examAttempts.id })).then((r) => r[0]!.id);
const finish = (id: string) => asServer((tx) => tx.update(examAttempts).set({ status: "SUBMITTED", submittedAt: new Date() }).where(eq(examAttempts.id, id)));

beforeAll(async () => {
  await ensureBank();
  demo = await signUp({ demo: true });
  stranger = await signUp();
  await seedDemo({ userId: demo });
});

describe("the answer key", () => {
  test("cannot be read by a candidate, not even during their own exam", async () => {
    const user = await signUp();
    await start(user, mini.id);
    expect(await failsWith(asUser(user, (tx) => tx.execute(sql`select score_value from civitas.question_options`)))).toBe(DENIED);
    expect(await failsWith(asUser(user, (tx) => tx.execute(sql`select explanation from civitas.questions`)))).toBe(DENIED);
    expect(await failsWith(asUser(user, (tx) => tx.select().from(questionOptions)))).toBe(DENIED);
    expect(await failsWith(asUser(user, (tx) => tx.select().from(questions)))).toBe(DENIED);
    expect(await failsWith(asUser(user, (tx) => tx.execute(sql`select * from civitas.question_options where score_value = 5`)))).toBe(DENIED);
  });

  test("questions open with the exam, and only those of its package", async () => {
    const user = await signUp();
    const count = () => asUser(user, async (tx) => (await tx.execute<{ q: number; o: number }>(sql`select (select count(id)::int from civitas.questions) as q, (select count(id)::int from civitas.question_options) as o`))[0]);
    expect(await count()).toEqual({ q: 0, o: 0 });
    await start(user, mini.id);
    expect(await count()).toEqual({ q: 22, o: 110 });
    const seen = await asUser(user, (tx) => tx.execute<{ package_id: string }>(sql`select distinct package_id from civitas.questions`));
    expect(seen.map((r) => r.package_id)).toEqual([mini.id]);
  });

  test("the review opens after submitting, for the owner alone, and closes during a second try", async () => {
    const user = await signUp();
    const review = (as: string, id: string) => asUser(as, (tx) => tx.execute<{ options: { score: number }[] }>(sql`select options from civitas.attempt_review(${id})`));
    const first = await start(user, mini.id);
    expect(await review(user, first)).toHaveLength(0);
    await finish(first);
    const opened = await review(user, first);
    expect(opened).toHaveLength(22);
    expect(opened[0]!.options.map((o) => o.score)).toHaveLength(5);
    expect(await review(stranger, first)).toHaveLength(0);
    const second = await start(user, mini.id);
    expect(await review(user, first)).toHaveLength(0);
    await finish(second);
    expect(await review(user, first)).toHaveLength(22);
  });

  test("a broken key is refused by the database", async () => {
    const question = full.questions[0]!;
    const set = (score: number, option: string) => admin`update civitas.question_options set score_value = ${score} where id = ${option}`;
    expect(await failsWith(set(5, question.options.find((o) => o.score === 0)!.id))).toBe("23514");
    expect(await failsWith(set(0, question.options.find((o) => o.score === 5)!.id))).toBe("23514");
    expect(await failsWith(admin`insert into civitas.questions (id, package_id, subtest, topic_tag, difficulty, question_text, explanation, order_number) values (${randomUUID()}, ${full.id}, 'TWK', 'Kosong', 'EASY', 'Soal tanpa pilihan', 'Tidak ada', 999)`)).toBe("23514");
  });
});

describe("a candidate's own rows", () => {
  test("another person's exams, answers and profile are invisible", async () => {
    const seen = await asUser(stranger, async (tx) => ({
      attempts: await tx.select().from(examAttempts), answers: await tx.select().from(attemptAnswers), payments: await tx.select().from(payments), profiles: await tx.select().from(profiles),
    }));
    expect([seen.attempts.length, seen.answers.length, seen.payments.length]).toEqual([0, 0, 0]);
    expect(seen.profiles.map((p) => p.id)).toEqual([stranger]);
    expect(await asUser(demo, async (tx) => (await tx.select().from(examAttempts)).length)).toBe(3);
  });

  test("scores, VIP status and payments cannot be written by a member", async () => {
    const asDemo = (query: ReturnType<typeof sql>) => failsWith(asUser(demo, (tx) => tx.execute(query)));
    expect(await asDemo(sql`update civitas.exam_attempts set score_twk = 150`)).toBe(DENIED);
    expect(await asDemo(sql`insert into civitas.exam_attempts (user_id, package_id, expires_at) values (${demo}, ${full.id}, now() + interval '1 day')`)).toBe(DENIED);
    expect(await asDemo(sql`update civitas.attempt_answers set selected_option_id = null`)).toBe(DENIED);
    expect(await asDemo(sql`update civitas.profiles set is_pro = true`)).toBe(DENIED);
    expect(await asDemo(sql`insert into civitas.payments (user_id, midtrans_order_id, amount_idr, status) values (${demo}, 'x', 1, 'SETTLEMENT')`)).toBe(DENIED);
    expect(await asDemo(sql`select * from civitas_private.simulated_participants`)).toBe(DENIED);
    expect(await asDemo(sql`select * from civitas_private.standings`)).toBe(DENIED);
  });

  test("a member can change their own profile and nobody else's", async () => {
    const rename = (id: string) => asUser(stranger, (tx) => tx.update(profiles).set({ fullName: "Nama Baru" }).where(eq(profiles.id, id)).returning({ id: profiles.id }));
    expect(await rename(stranger)).toHaveLength(1);
    expect(await rename(demo)).toHaveLength(0);
  });

  test("packages and formations are open to every member", async () => {
    const [p, f] = await asUser(stranger, async (tx) => [await tx.select().from(examPackages), await tx.select().from(formations)] as const);
    expect(p.length).toBe(3);
    expect(f.length).toBeGreaterThan(10);
  });

  test("the browser roles reach nothing in the schema", async () => {
    for (const role of ["anon", "authenticated"]) {
      expect(await failsWith(admin.begin(async (tx) => { await tx.unsafe(`set local role ${role}`); await tx`select * from civitas.profiles`; })), role).toBe(DENIED);
    }
  });
});

describe("exam rules in the database", () => {
  test("only one exam runs at a time", async () => {
    const user = await signUp();
    const results = await Promise.allSettled([start(user, mini.id), start(user, full.id), start(user, skb.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  test("an answer must be an option of that very question", async () => {
    const user = await signUp();
    const attemptId = await start(user, mini.id);
    const [a, b] = mini.questions as [(typeof mini.questions)[0], (typeof mini.questions)[0]];
    const answer = (question: string, option: string) => failsWith(asServer((tx) => tx.insert(attemptAnswers).values({ attemptId, questionId: question, selectedOptionId: option })));
    expect(await answer(a.id, b.options[0]!.id)).toBe("23503");
    expect(await answer(a.id, a.options[0]!.id)).toBeUndefined();
    expect(await answer(a.id, a.options[1]!.id)).toBe("23505");
  });
});

describe("documents in storage", () => {
  const as = <T>(user: string, work: (tx: Parameters<Parameters<typeof admin.begin>[1]>[0]) => Promise<T>) => admin.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: user })}, true)`;
    await tx`set local role authenticated`;
    return work(tx);
  });
  const upload = (user: string, folder: string) => failsWith(as(user, (tx) => tx`insert into storage.objects (bucket_id, name) values ('sscasn-docs', ${`${folder}/ktp.pdf`})`));

  test("everyone has their own folder", async () => {
    const owner = await signUp();
    expect(await upload(owner, owner)).toBeUndefined();
    expect(await upload(stranger, owner)).toBe(DENIED);
    const list = (user: string) => as(user, (tx) => tx`select name from storage.objects`);
    expect(await list(owner)).toHaveLength(1);
    expect(await list(stranger)).toHaveLength(0);
    expect(await as(stranger, (tx) => tx`delete from storage.objects returning id`)).toHaveLength(0);
  });

  test("the shared demo account and people who never opened CivitasCAT cannot store a document", async () => {
    expect(await upload(demo, demo)).toBe(DENIED);
    const outsider = randomUUID();
    await admin`insert into auth.users (id, email) values (${outsider}, ${`${outsider}@example.com`})`;
    expect(await upload(outsider, outsider)).toBe(DENIED);
  });

  test("the bucket is private and takes only small PDF, JPEG and PNG files", async () => {
    const [bucket] = await admin`select public, file_size_limit::int as size, allowed_mime_types as types from storage.buckets where id = 'sscasn-docs'`;
    expect(bucket).toEqual({ public: false, size: 2 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png"] });
  });
});

test("the demo account keeps its password and email", async () => {
  expect(await failsWith(admin`update auth.users set encrypted_password = 'x' where id = ${demo}`)).toBe("P0001");
  expect(await failsWith(admin`update auth.users set email_change = 'x@example.com' where id = ${demo}`)).toBe("P0001");
});
