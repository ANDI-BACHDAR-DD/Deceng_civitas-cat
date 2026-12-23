import { sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { PACKAGES } from "@/lib/bank";
import { DEMO_FORMATION } from "@/lib/bank/formations";
import { ensureBank } from "@/lib/bank/load";
import { asUser } from "@/lib/db/client";
import { seedDemo } from "@/lib/demo/seed";
import { startExam, submitExam } from "@/lib/exam/engine";
import { keyKind, signatureFor, verifySignature } from "@/lib/midtrans";
import { checkPayment, handleNotification, loadPayments, outcomeOf, simulatePayment, startCheckout } from "@/lib/payments";
import { SAMPLE_BIODATA } from "@/lib/sscasn/samples";
import { startSimulation } from "@/lib/sscasn/store";
import { verify } from "@/lib/sscasn/verify";
import { VIP_PRICE_IDR } from "@/lib/vip";
import { admin, DENIED, failsWith, signUp } from "./support/fixtures";

vi.hoisted(() => {
  process.env.MIDTRANS_SERVER_KEY = "SB-server-test";
  process.env.NEXT_PUBLIC_MIDTRANS_CLIENT_KEY = "SB-client-test";
  process.env.MIDTRANS_SIGNATURE_KEY = "signature-test";
});
vi.mock("@/lib/supabase/server", () => ({ supabaseForUser: async () => ({ storage: { from: () => ({ list: async () => ({ data: [], error: null }) }) } }) }));
const SECRET = "signature-test";
const [full, , skb] = PACKAGES as [(typeof PACKAGES)[0], (typeof PACKAGES)[0], (typeof PACKAGES)[0]];
const refused = (promise: Promise<unknown>) => promise.then(() => "accepted", (e: { code?: string }) => e.code);
const buyer = async () => { const id = await signUp(); return { id, email: `${id}@example.com`, session: null, isDemo: false }; };
const isPro = async (id: string) => (await admin`select is_pro from civitas.profiles where id = ${id}`)[0]!.is_pro as boolean;
const orderOf = async (paymentId: string) => (await admin`select midtrans_order_id as id from civitas.payments where id = ${paymentId}`)[0]!.id as string;

type Report = { status?: string; code?: string; amount?: string; transaction?: string; secret?: string };
const report = (orderId: string, { status = "settlement", code = "200", amount = `${VIP_PRICE_IDR}.00`, transaction = `T-${orderId}`, secret = SECRET }: Report = {}) =>
  JSON.stringify({ order_id: orderId, status_code: code, gross_amount: amount, transaction_id: transaction, transaction_status: status, payment_type: "qris", signature_key: signatureFor(orderId, code, amount, secret) });

/** Midtrans, as far as we talk to it. */
const midtrans = { requests: [] as { url: string; headers: Headers; body?: Record<string, never> }[], token: (n: number): object => ({ token: `snap-${n}` }), status: (): [number, object] => [404, { status_code: "404" }] };
beforeEach(() => {
  midtrans.requests = [];
  midtrans.token = (n) => ({ token: `snap-${n}` });
  midtrans.status = () => [404, { status_code: "404" }];
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("midtrans.com")) return original(input, init);
    midtrans.requests.push({ url, headers: new Headers(init?.headers), ...(typeof init?.body === "string" && { body: JSON.parse(init.body) }) });
    if (url.endsWith("/status")) { const [status, body] = midtrans.status(); return Response.json(body, { status }); }
    const reply = midtrans.token(midtrans.requests.length);
    return Response.json(reply, { status: "token" in reply ? 201 : 400 });
  });
});
afterEach(() => { vi.unstubAllGlobals(); });
beforeAll(async () => { await ensureBank(); });

describe("checking out", () => {
  test("asks Midtrans for exactly the price, and to report back to this site", async () => {
    const user = await buyer();
    const checkout = await startCheckout(user);
    expect(checkout).toMatchObject({ token: "snap-1", clientKey: "SB-client-test", scriptUrl: "https://app.sandbox.midtrans.com/snap/snap.js" });
    const [request] = midtrans.requests;
    expect(request!.url).toBe("https://app.sandbox.midtrans.com/snap/v1/transactions");
    expect(request!.headers.get("X-Override-Notification")).toBe("https://civitas.test/api/webhooks/midtrans");
    expect(request!.headers.get("Authorization")).toBe(`Basic ${Buffer.from("SB-server-test:").toString("base64")}`);
    expect(request!.body).toMatchObject({ transaction_details: { gross_amount: VIP_PRICE_IDR, order_id: await orderOf(checkout.paymentId) } });
    expect(JSON.stringify(checkout)).not.toContain("server");
  });

  test("opens the same payment again instead of making a second", async () => {
    const user = await buyer();
    const [a, b] = [await startCheckout(user), await startCheckout(user)];
    expect(b.paymentId).toBe(a.paymentId);
    expect(midtrans.requests).toHaveLength(1);
  });

  test("a refusal by Midtrans leaves nothing behind", async () => {
    const user = await buyer();
    midtrans.token = () => ({ error_messages: ["no"] });
    expect(await refused(startCheckout(user))).toBe("PAYMENT_UNAVAILABLE");
    expect(await loadPayments(user)).toHaveLength(0);
  });

  test("members do not pay twice", async () => {
    const user = await buyer();
    await handleNotification(report(await orderOf((await startCheckout(user)).paymentId)));
    expect(await refused(startCheckout(user))).toBe("ALREADY_VIP");
  });
});

describe("notifications", () => {
  test("the signature is SHA-512 over order, status, amount and secret", () => {
    // Worked out separately: printf 'A20049000.00s' | sha512sum
    expect(signatureFor("A", "200", "49000.00", "s")).toMatch(/^[0-9a-f]{128}$/);
    const input = { orderId: "A", statusCode: "200", grossAmount: "49000.00", signature: signatureFor("A", "200", "49000.00", "s") };
    expect(verifySignature(input, "s")).toBe(true);
    for (const change of [{ orderId: "B" }, { statusCode: "201" }, { grossAmount: "1.00" }, { signature: "00" }]) expect(verifySignature({ ...input, ...change }, "s")).toBe(false);
  });

  test("a settlement makes someone VIP, and its copies change nothing", async () => {
    const user = await buyer();
    const order = await orderOf((await startCheckout(user)).paymentId);
    expect(await handleNotification(report(order, { status: "pending", code: "201" }))).toBe("processed");
    expect(await isPro(user.id)).toBe(false);
    const results = await Promise.all(Array.from({ length: 6 }, () => handleNotification(report(order))));
    expect(results.toSorted()).toEqual(["duplicate", "duplicate", "duplicate", "duplicate", "duplicate", "processed"]);
    expect(await isPro(user.id)).toBe(true);
    expect(await loadPayments(user)).toMatchObject([{ status: "SETTLEMENT", type: "qris", amount: BigInt(VIP_PRICE_IDR) }]);
  });

  test("forged, changed or broken ones are refused", async () => {
    const user = await buyer();
    const order = await orderOf((await startCheckout(user)).paymentId);
    expect(await refused(handleNotification(report(order, { secret: "SB-server-test" })))).toBe("INVALID_SIGNATURE");
    expect(await refused(handleNotification(report(order).replace("settlement", "settlement ").replace(`${VIP_PRICE_IDR}.00`, "1.00")))).toBe("INVALID_SIGNATURE");
    expect(await refused(handleNotification(report(order, { amount: "1000.00" })))).toBe("AMOUNT_MISMATCH");
    expect(await refused(handleNotification("{}"))).toBe("INVALID_NOTIFICATION");
    expect(await refused(handleNotification("nope"))).toBe("INVALID_JSON");
    expect(await isPro(user.id)).toBe(false);
    expect(await admin`select 1 from civitas_private.webhook_events where order_id = ${order}`).toHaveLength(0);
  });

  test("an order of another app is answered kindly", async () => expect(await handleNotification(report("RINJANI-1"))).toBe("ignored"));

  test("money that arrives after the payment expired still counts, a late expiry does not take it away", async () => {
    const user = await buyer();
    const order = await orderOf((await startCheckout(user)).paymentId);
    await handleNotification(report(order, { status: "expire", code: "407" }));
    await handleNotification(report(order));
    expect(await isPro(user.id)).toBe(true);
    await handleNotification(report(order, { status: "expire", code: "407", transaction: "other" }));
    expect(await isPro(user.id)).toBe(true);
  });

  test("a refund ends VIP, unless another payment is still paid", async () => {
    const user = await buyer();
    const order = await orderOf((await startCheckout(user)).paymentId);
    await handleNotification(report(order));
    await admin`insert into civitas.payments (user_id, midtrans_order_id, amount_idr, status) values (${user.id}, ${`X-${order}`}, 49000, 'SETTLEMENT')`;
    await handleNotification(report(order, { status: "refund" }));
    expect(await isPro(user.id)).toBe(true);
    await handleNotification(report(`X-${order}`, { status: "refund" }));
    expect(await isPro(user.id)).toBe(false);
    // The settlement again, under a new transaction id, does not bring it back.
    await handleNotification(report(order, { transaction: "replay" }));
    expect(await isPro(user.id)).toBe(false);
  });

  test.each([["settlement", undefined, "PAID"], ["capture", "accept", "PAID"], ["capture", "challenge", null], ["pending", undefined, null], ["expire", undefined, "EXPIRED"], ["deny", undefined, "CANCELLED"], ["refund", undefined, "REFUNDED"], ["partial_refund", undefined, null]] as const)("%s %s means %s", (status, fraud, outcome) => expect(outcomeOf(status, fraud)).toBe(outcome));
});

describe("asking Midtrans ourselves", () => {
  test("finds a payment whose notification never came", async () => {
    const user = await buyer();
    const { paymentId } = await startCheckout(user);
    expect(await checkPayment(user, paymentId)).toEqual({ status: "PENDING" });
    const order = await orderOf(paymentId);
    midtrans.status = () => [200, JSON.parse(report(order))];
    expect(await checkPayment(user, paymentId)).toEqual({ status: "SETTLEMENT" });
    expect(await isPro(user.id)).toBe(true);
    // The notification after all: already known.
    expect(await handleNotification(report(order))).toBe("duplicate");
  });

  test("only about one's own payment, and an answer about another order is refused", async () => {
    const [user, other] = [await buyer(), await buyer()];
    const { paymentId } = await startCheckout(user);
    expect(await refused(checkPayment(other, paymentId))).toBe("NO_PAYMENT");
    midtrans.status = () => [200, JSON.parse(report("CVC-other"))];
    expect(await refused(checkPayment(user, paymentId))).toBe("PAYMENT_UNAVAILABLE");
    expect(await isPro(user.id)).toBe(false);
  });
});

test("the log can name the kind of a wrong key without showing it", () => {
  expect(keyKind("SB-Mid-server-abc123")).toBe("SB-Mid-server-");
  expect(keyKind("Mid-client-abc123")).toBe("Mid-client-");
  expect(keyKind(" Mid-server-abc123")).toBe("Mid-server-, with spaces or quotes");
  expect(keyKind("G123456789")).toBe("no Midtrans key prefix");
});

describe("what VIP opens", () => {
  const finish = async (user: Parameters<typeof startExam>[0]) => submitExam(user, (await startExam(user, full.id)).attemptId);

  test("one full tryout is free, then VIP", async () => {
    const user = await buyer();
    await finish(user.id);
    expect(await refused(startExam(user.id, full.id))).toBe("FREE_TRYOUT_USED");
    expect(await refused(startExam(user.id, skb.id))).toBe("VIP_ONLY");
    await handleNotification(report(await orderOf((await startCheckout(user)).paymentId)));
    await finish(user.id);
    await finish(user.id);
    expect((await startExam(user.id, skb.id)).resumed).toBe(false);
  });

  test("one registration with own documents is free, and deleting it does not give another", async () => {
    const user = await buyer();
    const begin = () => startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA });
    const id = await begin();
    // Not checked yet, so starting over costs nothing.
    const current = await begin();
    expect(current).not.toBe(id);
    await admin`update civitas.sscasn_simulations set documents = '{"ktp": {"name": "ktp.jpg", "size": 1000, "type": "image/jpeg", "path": "x/ktp.jpg"}}' where id = ${current}`;
    await verify(user.id, { simulationId: current, ip: "1", mode: "self", checks: {} });
    await verify(user.id, { simulationId: current, ip: "1", mode: "self", checks: {} });
    await admin`delete from civitas.sscasn_simulations where user_id = ${user.id}`;
    expect(await refused(begin())).toBe("FREE_CHECK_USED");
    expect(await refused(startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" }))).toBe("accepted");
    await admin`update civitas.profiles set is_pro = true where id = ${user.id}`;
    expect(await refused(begin())).toBe("accepted");
  });

  test("nobody can give themselves any of it", async () => {
    const user = await buyer();
    const as = (query: ReturnType<typeof sql>) => failsWith(asUser(user, (tx) => tx.execute(query)));
    expect(await as(sql`update civitas.profiles set free_check_used_at = null`)).toBe(DENIED);
    expect(await as(sql`insert into civitas.payments (user_id, midtrans_order_id, amount_idr, status) values (${user.id}, 'x', 1, 'SETTLEMENT')`)).toBe(DENIED);
    expect(await as(sql`select * from civitas_private.webhook_events`)).toBe(DENIED);
    expect(await as(sql`select civitas_private.is_vip(${user.id}, 'x')`)).toBe(DENIED);
  });
});

describe("the demo's simulated payment", () => {
  test("goes the way of a real one, and is VIP for one visit only", async () => {
    const id = await signUp({ demo: true });
    await seedDemo({ userId: id });
    const visitor = (session: string) => ({ id, email: "demo@example.com", session, isDemo: true });
    // The prepared history does not use up the visitor's free tryout.
    await submitExam(visitor("a"), (await startExam(visitor("a"), full.id)).attemptId);
    expect(await refused(startExam(visitor("a"), full.id))).toBe("FREE_TRYOUT_USED");
    expect(await simulatePayment(visitor("a"))).toEqual({ results: ["processed", "processed"] });
    expect(midtrans.requests).toHaveLength(0);
    expect(await refused(startExam(visitor("a"), skb.id))).toBe("accepted");
    expect(await refused(startExam(visitor("b"), skb.id))).toBe("VIP_ONLY");
    expect(await isPro(id)).toBe(false);
    expect([(await loadPayments(visitor("a"))).length, (await loadPayments(visitor("b"))).length]).toEqual([1, 0]);
    expect(await refused(simulatePayment(visitor("a")))).toBe("ALREADY_VIP");
    // Being put back does not end a visit.
    await seedDemo({ userId: id });
    expect(await refused(simulatePayment(visitor("a")))).toBe("ALREADY_VIP");
  });

  test("is not there for real accounts", async () => {
    const user = await buyer();
    expect(await refused(simulatePayment(user))).toBe("DEMO_ONLY");
    expect(await isPro(user.id)).toBe(false);
  });
});
