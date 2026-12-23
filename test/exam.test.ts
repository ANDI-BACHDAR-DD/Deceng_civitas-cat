import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, test } from "vitest";
import { DEMO_FORMATION, FORMATIONS } from "@/lib/bank/formations";
import { PACKAGES } from "@/lib/bank";
import { BANK_VERSION, ensureBank, writeBank } from "@/lib/bank/load";
import { asServer } from "@/lib/db/client";
import { examAttempts, profiles } from "@/lib/db/schema";
import { seedDemo } from "@/lib/demo/seed";
import { eligibility } from "@/lib/exam/eligibility";
import { rankKey, recordScore, standingOf, syncLeaderboards, totalOf } from "@/lib/exam/leaderboard";
import { loadDashboard, loadReview } from "@/lib/exam/results";
import { meetsPassingGrade, scoreExam } from "@/lib/exam/scoring";
import { redis } from "@/lib/redis";
import { safeNext } from "@/lib/safe-next";
import { admin, signUp } from "./support/fixtures";

const GENERAL = { twk: 65, tiu: 80, tkp: 166 };
let demo: string;

beforeAll(async () => {
  await redis()!.flushdb();
  await ensureBank();
  demo = await signUp({ demo: true });
  await seedDemo({ userId: demo });
});

describe("scoring", () => {
  test("adds the option's own points per subtest, and nothing for an empty answer", () => {
    expect(scoreExam([{ subtest: "TWK", points: 5 }, { subtest: "TWK", points: 0 }, { subtest: "TIU", points: 5 }, { subtest: "TKP", points: 3 }, { subtest: "TKP", points: null }, { subtest: "SKB", points: 5 }]))
      .toEqual({ twk: 5, tiu: 5, tkp: 3, skb: 5, total: 18 });
  });

  test("a perfect SKD is worth 550", () => {
    expect(scoreExam(PACKAGES[0]!.questions.map((q) => ({ subtest: q.subtest, points: Math.max(...q.options.map((o) => o.score)) })))).toMatchObject({ twk: 150, tiu: 175, tkp: 225, total: 550 });
  });

  test.each([
    [{ twk: 65, tiu: 80, tkp: 166 }, true],
    [{ twk: 60, tiu: 175, tkp: 225 }, false],
    [{ twk: 150, tiu: 75, tkp: 225 }, false],
    [{ twk: 150, tiu: 175, tkp: 165 }, false],
  ])("%o meets the passing grade: %s", (scores, passed) => expect(meetsPassingGrade(scores, GENERAL)).toBe(passed));
});

describe("ranking", () => {
  test("total first, then TKP, then TIU, for every possible pair of neighbours", () => {
    const ordered = [{ total: 401, tkp: 166, tiu: 85 }, { total: 400, tkp: 190, tiu: 80 }, { total: 400, tkp: 180, tiu: 120 }, { total: 400, tkp: 180, tiu: 115 }, { total: 399, tkp: 225, tiu: 100 }];
    expect(ordered.map(rankKey)).toEqual(ordered.map(rankKey).sort((a, b) => b - a));
    expect(new Set(ordered.map(rankKey)).size).toBe(5);
    expect(totalOf(rankKey({ total: 550, tkp: 225, tiu: 175 }))).toBe(550);
    expect(Number.isSafeInteger(rankKey({ total: 550, tkp: 225, tiu: 175 }))).toBe(true);
  });

  /** The same question to Redis and to PostgreSQL. */
  async function both(score: { total: number; tkp: number; tiu: number }, formation: { id: string; quota: number }) {
    const fromRedis = await standingOf(score, formation);
    await redis()!.rename("civitas:leaderboard:national", "civitas:test:away");
    const fromPostgres = await standingOf(score, formation);
    await redis()!.rename("civitas:test:away", "civitas:leaderboard:national");
    return [fromRedis, fromPostgres] as const;
  }

  test.each(FORMATIONS.map((f) => [f.agency, f] as const))("Redis and PostgreSQL agree: %s", async (_, f) => {
    for (const score of [{ total: 550, tkp: 225, tiu: 175 }, { total: 405, tkp: 180, tiu: 110 }, { total: 311, tkp: 166, tiu: 80 }]) {
      const [a, b] = await both(score, { id: f.id, quota: f.quota });
      expect(a).toEqual(b);
      expect(a.formation!.slots).toBe(f.quota * 3);
    }
  });

  test("the best score is first, equal scores share a rank", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const score = { total: 549, tkp: 224, tiu: 175 };
    const formation = { id: DEMO_FORMATION.id, quota: DEMO_FORMATION.quota };
    for (const user of [a, b]) await recordScore(user, score, formation.id, true);
    expect((await standingOf(score, formation)).formation!.rank).toBe(1);
    expect((await standingOf({ ...score, total: 548 }, formation)).formation!.rank).toBe(3);
    await redis()!.zrem("civitas:leaderboard:national", `user:${a}`, `user:${b}`);
    await redis()!.zrem(`civitas:leaderboard:formation:${formation.id}`, `user:${a}`, `user:${b}`);
  });

  test("a worse second exam does not lower a rank, and failing keeps someone off the formation's list", async () => {
    const user = await signUp();
    const board = `civitas:leaderboard:formation:${DEMO_FORMATION.id}`;
    await recordScore(user, { total: 400, tkp: 180, tiu: 110 }, DEMO_FORMATION.id, false);
    expect(await redis()!.zscore(board, `user:${user}`)).toBeNull();
    await recordScore(user, { total: 300, tkp: 150, tiu: 90 }, DEMO_FORMATION.id, false);
    expect(totalOf(Number(await redis()!.zscore("civitas:leaderboard:national", `user:${user}`)))).toBe(400);
    await redis()!.zrem("civitas:leaderboard:national", `user:${user}`);
  });

  test("a Redis that lost everything is filled again from PostgreSQL", async () => {
    const before = await redis()!.zcard("civitas:leaderboard:national");
    await redis()!.flushdb();
    expect(await syncLeaderboards(BANK_VERSION)).toBe(true);
    expect(await redis()!.zcard("civitas:leaderboard:national")).toBe(before);
    expect(await syncLeaderboards(BANK_VERSION)).toBe(false);
  });
});

describe("the bank in the database", () => {
  test("holds every question, and writing it again changes nothing", async () => {
    const count = async () => (await admin`select (select count(*)::int from civitas.questions) as q, (select count(*)::int from civitas.question_options) as o`)[0];
    expect(await count()).toEqual({ q: 152, o: 760 });
    expect(await writeBank()).toBe(false);
    await admin`update civitas_private.settings set value = 'old' where key = 'bank_version'`;
    // Two servers starting together: one writes, the other finds it done.
    expect((await Promise.all([writeBank(), writeBank()])).sort()).toEqual([false, true]);
    expect(await count()).toEqual({ q: 152, o: 760 });
  });

  test("a corrected question reaches the database without losing finished exams", async () => {
    const q = PACKAGES[0]!.questions[0]!;
    await admin`update civitas.questions set question_text = 'Teks lama yang salah' where id = ${q.id}`;
    await admin`update civitas_private.settings set value = 'old' where key = 'bank_version'`;
    await writeBank();
    expect((await admin`select question_text from civitas.questions where id = ${q.id}`)[0]!.question_text).toBe(q.text);
    expect((await admin`select count(*)::int as n from civitas.attempt_answers a join civitas.exam_attempts e on e.id = a.attempt_id where e.user_id = ${demo}`)[0]!.n).toBe(22 + 110 + 110);
  });
});

describe("the demo candidate", () => {
  test("passes the second time but misses the SKB places, as the front page says", async () => {
    const data = await loadDashboard(demo, DEMO_FORMATION.id);
    expect(data.attempts.map((a) => [a.pack.slug, a.isPassedPg])).toEqual([["skd-lengkap-1", true], ["skd-lengkap-1", false], ["skd-mini-1", false]]);
    const place = data.standing!.formation!;
    expect(place.slots).toBe(24);
    expect(place.rank).toBeGreaterThan(24);
    expect(place.lastTotal! - data.latest!.total).toBeGreaterThan(0);
    expect(place.lastTotal! - data.latest!.total).toBeLessThan(20);
  });

  test("stored scores equal the points of the stored answers", async () => {
    const rows = await admin`
      select e.total_score as stored, sum(coalesce(o.score_value, 0))::int as counted from civitas.exam_attempts e
      join civitas.attempt_answers a on a.attempt_id = e.id left join civitas.question_options o on o.id = a.selected_option_id where e.user_id = ${demo} group by e.id`;
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.stored).toBe(r.counted);
  });

  test("weak topics come first, and add up to the scores", async () => {
    const { topics, attempts } = await loadDashboard(demo, null);
    expect(topics[0]!.topic).toBe("Figural");
    expect(topics.reduce((sum, t) => sum + t.points, 0)).toBe(attempts.reduce((sum, a) => sum + a.total, 0));
  });

  test("the review shows every question with its key", async () => {
    const [latest] = (await loadDashboard(demo, null)).attempts;
    const review = await loadReview(demo, latest!.id);
    expect(review!.questions).toHaveLength(110);
    expect(review!.questions.reduce((sum, q) => sum + q.score, 0)).toBe(latest!.total);
    expect(await loadReview(await signUp(), latest!.id)).toBeNull();
  });

  test("is left alone while fresh, and put back once it is old", async () => {
    await asServer((tx) => tx.update(profiles).set({ fullName: "Diubah pengunjung", isPro: true }).where(eq(profiles.id, demo)));
    await asServer((tx) => tx.delete(examAttempts).where(eq(examAttempts.userId, demo)));
    expect(await seedDemo({ userId: demo, olderThanMinutes: 30 })).toBe(false);
    const later = new Date(Date.now() + 31 * 60_000);
    expect((await Promise.all([seedDemo({ userId: demo, olderThanMinutes: 30, now: later }), seedDemo({ userId: demo, olderThanMinutes: 30, now: later })])).sort()).toEqual([false, true]);
    const [profile] = await asServer((tx) => tx.select().from(profiles).where(eq(profiles.id, demo)));
    expect(profile).toMatchObject({ fullName: "Andi Pratama", isPro: false, majorName: "Teknologi Informasi" });
    expect((await asServer((tx) => tx.execute(sql`select 1 from civitas.exam_attempts where user_id = ${demo}`))).length).toBe(3);
  });
});

test("a degree has to match a formation by level and by name", () => {
  const f = { educationLevels: ["S1", "D4"] as const, requiredMajors: ["Teknologi Informasi", "Sistem Informasi"] };
  expect(eligibility(f, "S1", "teknologi informasi")).toBe("fits");
  expect(eligibility(f, "S1", "S-1 Teknologi Informasi")).toBe("fits");
  expect(eligibility(f, "S1", "Teknologi Pangan")).toBe("major");
  expect(eligibility(f, "D3", "Teknologi Informasi")).toBe("level");
  expect(eligibility(f, null, "Teknologi Informasi")).toBe("unknown");
});

test("?next= only leads inside the app", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  expect(safeNext(`/dashboard/results/${id}`)).toBe(`/dashboard/results/${id}`);
  for (const bad of ["https://evil.example", "//evil.example", "/dashboard/../x", "/dashboard?x=//evil", undefined]) expect(safeNext(bad)).toBe("/dashboard");
});
