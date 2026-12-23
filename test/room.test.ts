import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PACKAGES } from "@/lib/bank";
import { DEMO_FORMATION } from "@/lib/bank/formations";
import { ensureBank } from "@/lib/bank/load";
import type { Question } from "@/lib/bank/types";
import { seedDemo } from "@/lib/demo/seed";
import type { AnswerInput } from "@/lib/exam/answers";
import { AnswerQueue, type Answer, type Connection } from "@/lib/exam/answer-queue";
import { closeExpired, loadRoom, saveAnswers, startExam, submitExam, type Room } from "@/lib/exam/engine";
import { loadDashboard, loadReview, loadRunning } from "@/lib/exam/results";
import { redis } from "@/lib/redis";
import { loadSimulations, startSimulation } from "@/lib/sscasn/store";
import { admin, signUp } from "./support/fixtures";

const full = PACKAGES.find((p) => p.isRanked)!;
const mini = PACKAGES.find((p) => p.isFree && !p.isRanked && p.category === "SKD")!;
const vip = PACKAGES.find((p) => !p.isFree)!;

/** An answer worth the given number of points. */
const pick = (q: Question, points: number) => q.options.find((o) => o.score === points)!.id;
const answer = (q: Question, points: number, more: Partial<Answer> = {}) => ({ questionId: q.id, optionId: pick(q, points), flagged: false, seconds: 10, ...more });
const batch = (...answers: AnswerInput["answers"]): AnswerInput => ({ answers, tabSwitches: 0 });
const attempt = async (id: string) => (await admin`select * from civitas.exam_attempts where id = ${id}`)[0]!;
const stored = async (id: string) => (await admin`select count(*)::int as n from civitas.attempt_answers where attempt_id = ${id}`)[0]!.n as number;
/** Moves the whole exam back in time, so that it ran out this many seconds ago. In Redis too, if asked. */
async function runOut(id: string, secondsAgo: number, inRedis = false) {
  await admin`update civitas.exam_attempts set started_at = started_at - (expires_at - now()) - make_interval(secs => ${secondsAgo}), expires_at = now() - make_interval(secs => ${secondsAgo}) where id = ${id}`;
  if (inRedis) await redis()!.set(`civitas:exam:attempt:${id}:expires`, String(Date.now() - secondsAgo * 1000 + 10_000));
}
const code = (error: { code?: string }) => error.code;
const refused = (promise: Promise<unknown>) => promise.then(() => "accepted", code);

beforeAll(async () => {
  await redis()!.flushdb();
  await ensureBank();
});

describe("starting", () => {
  test("the clock is the database's, and lasts as long as the package says", async () => {
    const user = await signUp();
    const { attemptId, resumed } = await startExam(user, full.id);
    const exam = await attempt(attemptId);
    expect(resumed).toBe(false);
    expect(exam.expires_at.getTime() - exam.started_at.getTime()).toBe(full.minutes * 60_000);
    expect(Number(await redis()!.get(`civitas:exam:attempt:${attemptId}:expires`))).toBe(exam.expires_at.getTime() + 10_000);
  });

  test("ten clicks at once start one exam", async () => {
    const user = await signUp();
    const started = await Promise.all(Array.from({ length: 10 }, () => startExam(user, mini.id)));
    expect(new Set(started.map((s) => s.attemptId)).size).toBe(1);
    expect(started.filter((s) => !s.resumed)).toHaveLength(1);
  });

  test("a second package waits, a VIP package needs VIP, an unknown one does not exist", async () => {
    const user = await signUp();
    expect(await refused(startExam(user, vip.id))).toBe("VIP_ONLY");
    await startExam(user, mini.id);
    expect(await refused(startExam(user, full.id))).toBe("ANOTHER_EXAM");
    expect(await refused(startExam(user, user))).toBe("NO_PACKAGE");
    await admin`update civitas.profiles set is_pro = true where id = ${user}`;
    await submitExam(user, (await loadRunning(user))!.id);
    expect((await startExam(user, vip.id)).resumed).toBe(false);
  });
});

describe("the room", () => {
  test("holds every question, never a score or an explanation", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, full.id);
    const room = (await loadRoom(user, attemptId)) as Room;
    expect(room.questions).toHaveLength(110);
    expect(room.questions.map((q) => q.order)).toEqual(Array.from({ length: 110 }, (_, i) => i + 1));
    expect(Object.keys(room.questions[0]!).sort()).toEqual(["figure", "id", "options", "order", "subtest", "text"]);
    expect(new Set(room.questions.flatMap((q) => q.options.flatMap((o) => Object.keys(o))))).toEqual(new Set(["id", "label", "text", "figure"]));
    const sent = JSON.stringify(room);
    for (const q of full.questions) expect(sent).not.toContain(JSON.stringify(q.why).slice(1, -1));
  });

  test("keeps the subtests together, mixes the questions, and numbers them as the review does", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const [one, two] = [(await startExam(a, full.id)).attemptId, (await startExam(b, full.id)).attemptId];
    const order = async (user: string, id: string) => ((await loadRoom(user, id)) as Room).questions;
    const first = await order(a, one);
    expect(first.map((q) => q.subtest).join()).toBe([...Array(30).fill("TWK"), ...Array(35).fill("TIU"), ...Array(45).fill("TKP")].join());
    expect((await order(a, one)).map((q) => q.id)).toEqual(first.map((q) => q.id));
    expect((await order(b, two)).map((q) => q.id)).not.toEqual(first.map((q) => q.id));
    await submitExam(a, one);
    expect((await loadReview(a, one))!.questions.map((q) => q.id)).toEqual(first.map((q) => q.id));
  });

  test("nobody else gets in, or answers, or hands in", async () => {
    const [owner, other] = [await signUp(), await signUp()];
    const { attemptId } = await startExam(owner, mini.id);
    expect(await loadRoom(other, attemptId)).toBeNull();
    expect(await refused(saveAnswers(other, attemptId, batch(answer(mini.questions[0]!, 5))))).toBe("NO_EXAM");
    expect(await refused(submitExam(other, attemptId))).toBe("NO_EXAM");
    expect(await stored(attemptId)).toBe(0);
  });
});

describe("answers", () => {
  test("are kept, changed and taken up again, and time only adds up", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    const [q, r] = mini.questions as [Question, Question];
    const { remainingMs } = await saveAnswers(user, attemptId, { ...batch(answer(q, 0, { seconds: 40 }), answer(r, 5)), tabSwitches: 3 });
    expect(remainingMs).toBeGreaterThan((mini.minutes - 1) * 60_000);
    await saveAnswers(user, attemptId, { ...batch(answer(q, 5, { seconds: 12, flagged: true })), tabSwitches: 1 });
    const room = (await loadRoom(user, attemptId)) as Room;
    expect(room.answers.find((a) => a.questionId === q.id)).toEqual({ questionId: q.id, optionId: pick(q, 5), flagged: true, seconds: 40 });
    expect(room.answers).toHaveLength(2);
    expect(room.tabSwitches).toBe(3);
  });

  test("must belong to the package and to their question", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    const [q, r] = mini.questions as [Question, Question];
    await saveAnswers(user, attemptId, batch(answer(full.questions[0]!, 5)));
    expect(await stored(attemptId)).toBe(0);
    expect(await refused(saveAnswers(user, attemptId, batch(answer(r, 5), { ...answer(q, 5), optionId: pick(r, 5) })))).toBe("WRONG_OPTION");
    expect(await stored(attemptId)).toBe(0);
  });

  test("count until the time is up, with ten seconds for what was on its way", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    const [q, r] = mini.questions as [Question, Question];
    await runOut(attemptId, 5);
    expect((await saveAnswers(user, attemptId, batch(answer(q, 5)))).remainingMs).toBe(0);
    await runOut(attemptId, 12);
    expect(await refused(saveAnswers(user, attemptId, batch(answer(r, 5))))).toBe("TIME_UP");
    // The last chance to cheat: hand in with new answers after the end.
    await submitExam(user, attemptId, batch(answer(r, 5)));
    const exam = await attempt(attemptId);
    expect([exam.status, exam.total_score]).toEqual(["EXPIRED", 5]);
    expect(exam.submitted_at).toEqual(exam.expires_at);
    expect(await refused(saveAnswers(user, attemptId, batch(answer(r, 5))))).toBe("FINISHED");
  });

  test("Redis can only say that it is too late, and is not needed for anything", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    const key = `civitas:exam:attempt:${attemptId}:expires`;
    await redis()!.del(key);
    await saveAnswers(user, attemptId, batch(answer(mini.questions[0]!, 5)));
    // Redis believes in another hour, PostgreSQL knows better.
    await runOut(attemptId, 60);
    await redis()!.set(key, String(Date.now() + 3_600_000));
    expect(await refused(saveAnswers(user, attemptId, batch(answer(mini.questions[1]!, 5))))).toBe("TIME_UP");
    await runOut(attemptId, 60, true);
    expect(await refused(saveAnswers(user, attemptId, batch(answer(mini.questions[1]!, 5))))).toBe("TIME_UP");
    expect(await stored(attemptId)).toBe(1);
  });
});

describe("handing in", () => {
  /** Exactly the passing grade in TWK and TIU, and the given points for each TKP question. */
  const paper = (tkp: number) => full.questions.reduce<{ list: AnswerInput["answers"]; twk: number; tiu: number }>((so, q) => {
    if (q.subtest === "TKP") so.list.push(answer(q, tkp));
    else {
      const key = q.subtest === "TWK" ? "twk" : "tiu";
      const right = so[key] < (key === "twk" ? 65 : 80);
      if (right) so[key] += 5;
      so.list.push(answer(q, right ? 5 : 0));
    }
    return so;
  }, { list: [], twk: 0, tiu: 0 }).list;

  test("scores with the bank's own points, and ranks for the formation", async () => {
    const user = await signUp();
    await admin`update civitas.profiles set target_formation_id = ${DEMO_FORMATION.id} where id = ${user}`;
    const { attemptId } = await startExam(user, full.id);
    await submitExam(user, attemptId, batch(...paper(5)));
    expect(await attempt(attemptId)).toMatchObject({ status: "SUBMITTED", score_twk: 65, score_tiu: 80, score_tkp: 225, total_score: 370, is_passed_pg: true, formation_id: DEMO_FORMATION.id });
    expect(await redis()!.zscore(`civitas:leaderboard:formation:${DEMO_FORMATION.id}`, `user:${user}`)).toBeTruthy();
    const { standing, total } = (await loadReview(user, attemptId))!;
    expect(total).toBe(370);
    expect(standing!.formation!.slots).toBe(DEMO_FORMATION.quota * 3);
    expect(standing!.formation!.rank).toBeGreaterThan(1);
    const dashboard = await loadDashboard(user, DEMO_FORMATION.id);
    expect(dashboard.standing).toEqual(standing);
  });

  test("one subtest below its limit fails, whatever the total", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, full.id);
    // 45 questions worth 3 points: 135, below 166.
    await submitExam(user, attemptId, batch(...paper(3)));
    expect(await attempt(attemptId)).toMatchObject({ score_tkp: 135, is_passed_pg: false });
    expect((await loadReview(user, attemptId))!.standing!.formation).toBeNull();
  });

  test("twice at the same moment, it is scored once", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    await Promise.all(Array.from({ length: 6 }, (_, i) => submitExam(user, attemptId, batch(answer(mini.questions[i]!, 5)))));
    expect((await attempt(attemptId)).status).toBe("SUBMITTED");
    expect((await attempt(attemptId)).total_score).toBe(5);
    expect(await stored(attemptId)).toBe(1);
  });

  test("the short tryout and SKB stay out of the ranking, and SKB has no passing grade", async () => {
    const user = await signUp();
    await admin`update civitas.profiles set is_pro = true where id = ${user}`;
    for (const pack of [mini, vip]) {
      const { attemptId } = await startExam(user, pack.id);
      await submitExam(user, attemptId, batch(answer(pack.questions[0]!, 5)));
      expect((await attempt(attemptId)).is_passed_pg).toBe(pack === vip ? null : false);
      expect((await loadReview(user, attemptId))!.standing).toBeNull();
    }
    expect(await redis()!.zscore("civitas:leaderboard:national", `user:${user}`)).toBeNull();
  });

  test("an exam nobody came back to is closed by the next visit, with what was saved", async () => {
    const [gone, busy] = [await signUp(), await signUp()];
    const left = (await startExam(gone, mini.id)).attemptId;
    await saveAnswers(gone, left, batch(answer(mini.questions[0]!, 5)));
    const running = (await startExam(busy, mini.id)).attemptId;
    await runOut(left, 3600);
    expect(await closeExpired(busy)).toBe(0);
    expect(await closeExpired()).toBeGreaterThanOrEqual(1);
    expect(await attempt(left)).toMatchObject({ status: "EXPIRED", total_score: 5 });
    expect((await attempt(running)).status).toBe("IN_PROGRESS");
  });

  test("opening the room after the time shows the result instead", async () => {
    const user = await signUp();
    const { attemptId } = await startExam(user, mini.id);
    await runOut(attemptId, 1);
    expect(await loadRoom(user, attemptId)).toBe("over");
    expect((await attempt(attemptId)).status).not.toBe("IN_PROGRESS");
    expect((await startExam(user, mini.id)).resumed).toBe(false);
  });
});

describe("the shared demo account", () => {
  let id: string;
  const visitor = (session: string) => ({ id, session, isDemo: true });
  beforeAll(async () => {
    id = await signUp({ demo: true });
    await seedDemo({ userId: id });
  });

  test("gives every visitor an exam of their own", async () => {
    const [a, b] = [visitor("a"), visitor("b")];
    const before = (await loadDashboard(a, null)).attempts.length;
    const [one, two] = [(await startExam(a, mini.id)).attemptId, (await startExam(b, mini.id)).attemptId];
    expect(one).not.toBe(two);
    expect(await loadRoom(b, one)).toBeNull();
    expect(await refused(saveAnswers(b, one, batch(answer(mini.questions[0]!, 5))))).toBe("NO_EXAM");
    await submitExam(a, one, batch(answer(mini.questions[0]!, 5)));
    expect((await loadDashboard(a, null)).attempts).toHaveLength(before + 1);
    expect((await loadDashboard(b, null)).attempts).toHaveLength(before);
    expect(await loadReview(b, one)).toBeNull();
    // Someone else taking the package does not close the review of this visitor.
    expect((await loadReview(a, one))!.questions).toHaveLength(mini.questions.length);
  });

  test("shows a rank but leaves the ranking alone", async () => {
    const c = visitor("c");
    const score = () => redis()!.zscore("civitas:leaderboard:national", `user:${id}`);
    const before = await score();
    const { attemptId } = await startExam(c, full.id);
    await submitExam(c, attemptId, batch(...full.questions.map((q) => answer(q, 5))));
    expect((await loadReview(c, attemptId))!.standing!.national.rank).toBe(1);
    expect(await score()).toEqual(before);
    expect((await admin`select count(*)::int as n from civitas_private.standings where member = ${`user:${id}`} and score_twk = 150`)[0]!.n).toBe(0);
  });

  test("being put back does not end an exam someone is taking", async () => {
    const { attemptId } = await startExam(visitor("d"), full.id);
    const old = (await startExam(visitor("e"), full.id)).attemptId;
    await runOut(old, 6 * 3600);
    await seedDemo({ userId: id, olderThanMinutes: 0 });
    expect((await attempt(attemptId)).status).toBe("IN_PROGRESS");
    expect(await attempt(old)).toBeUndefined();
  });

  test("keeps registrations apart too", async () => {
    const biodata = { fullName: "Andi Pratama", educationLevel: "S1" as const, majorName: "Teknologi Informasi" };
    await startSimulation(visitor("f"), { formationId: DEMO_FORMATION.id, biodata });
    expect((await loadSimulations(visitor("f"))).current).toBeTruthy();
    await startSimulation(visitor("g"), { formationId: DEMO_FORMATION.id, biodata });
    expect((await loadSimulations(visitor("f"))).current).toBeTruthy();
    expect((await loadSimulations(visitor("h"))).current).toBeNull();
  });
});

describe("the answer queue in the browser", () => {
  const a = (optionId: string, seconds = 1): Answer => ({ optionId, flagged: false, seconds });
  function setUp(saved: string | null = null) {
    const calls: { action: string; body: AnswerInput }[] = [];
    const state = { storage: saved, connection: "saved" as Connection, closed: 0, time: 0, reply: (async () => ({ status: 200, remainingMs: 1000 })) as (action: string) => Promise<{ status: number; remainingMs?: number }> };
    const queue = new AnswerQueue({
      post: (action, body) => { calls.push({ action, body }); return state.reply(action); },
      storage: { read: () => state.storage, write: (value) => { state.storage = value; } },
      onConnection: (c) => { state.connection = c; }, onTime: (ms) => { state.time = ms; }, onClosed: () => { state.closed++; },
    });
    return { queue, calls, state, sent: () => calls.map((c) => c.body.answers.map((x) => `${x.questionId}${x.optionId}`).join()) };
  }
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  test("sends quick changes together, and only the last choice", async () => {
    const { queue, sent, state } = setUp();
    queue.set("1", a("A"));
    queue.set("1", a("B"));
    queue.set("2", a("C"));
    expect(state.storage).not.toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(sent()).toEqual(["1B,2C"]);
    expect([state.connection, state.time, state.storage]).toEqual(["saved", 1000, null]);
  });

  test("never has two requests on their way", async () => {
    const { queue, sent, state } = setUp();
    let open = 0, most = 0;
    state.reply = async () => { most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 1000)); open--; return { status: 200 }; };
    queue.set("1", a("A"));
    await vi.advanceTimersByTimeAsync(400);
    queue.set("1", a("B"));
    void queue.flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect([most, sent()]).toEqual([1, ["1A", "1B"]]);
  });

  test("keeps everything through a lost connection, newest choice first", async () => {
    const { queue, sent, state } = setUp();
    state.reply = async () => { throw new TypeError("Failed to fetch"); };
    queue.set("1", a("A"));
    queue.set("2", a("A"));
    await vi.advanceTimersByTimeAsync(400);
    expect(state.connection).toBe("offline");
    queue.set("1", a("B"));
    expect(Object.keys(JSON.parse(state.storage!)).sort()).toEqual(["1", "2"]);
    state.reply = async () => ({ status: 200 });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(sent().at(-1)!.split(",").sort()).toEqual(["1B", "2A"]);
    expect([state.connection, state.storage]).toEqual(["saved", null]);
  });

  test("takes up what an earlier visit could not send, for questions of this exam only", async () => {
    const { queue, sent } = setUp(JSON.stringify({ 1: a("A"), 9: a("X") }));
    expect([...queue.restore(new Set(["1", "2"])).keys()]).toEqual(["1"]);
    queue.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(sent()).toEqual(["1A"]);
    expect(setUp("not json").queue.restore(new Set(["1"])).size).toBe(0);
  });

  test("hands in the last answers with the exam, and stops there", async () => {
    const { queue, calls, state } = setUp();
    queue.set("1", a("A"));
    expect(await queue.submit()).toBe(true);
    queue.set("2", a("B"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual([{ action: "submit", body: { answers: [{ questionId: "1", optionId: "A", flagged: false, seconds: 1 }], tabSwitches: 0 } }]);
    expect(state.storage).toBeNull();
  });

  test("a failed hand-in loses nothing", async () => {
    const { queue, sent, state } = setUp();
    state.reply = async () => ({ status: 500 });
    queue.set("1", a("A"));
    expect(await queue.submit()).toBe(false);
    expect(state.storage).toContain('"1"');
    state.reply = async () => ({ status: 200 });
    expect(await queue.submit()).toBe(true);
    expect(sent().at(-1)).toBe("1A");
  });

  test("tells the room when the server says it is over", async () => {
    const { queue, state } = setUp();
    state.reply = async () => ({ status: 409 });
    queue.set("1", a("A"));
    await vi.advanceTimersByTimeAsync(400);
    expect(state.closed).toBe(1);
  });
});
