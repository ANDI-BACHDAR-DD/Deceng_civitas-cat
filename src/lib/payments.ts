import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { User } from "./auth";
import { asServer, asUser, type Tx } from "./db/client";
import { payments, profiles } from "./db/schema";
import { appUrl } from "./env";
import { AppError } from "./errors";
import { log } from "./log";
import { createSnapToken, fetchStatus, midtransConfig, signatureFor, snapScriptUrl, verifySignature } from "./midtrans";
import { VIP_PRICE_IDR } from "./vip";

type Buyer = Pick<User, "id" | "email" | "session" | "isDemo">;
const HOURS = 24;
const newOrderId = () => `CVC-${randomBytes(9).toString("base64url").replace(/[-_]/g, "0")}-${Date.now().toString(36)}`;
const own = (user: Buyer) => and(eq(payments.userId, user.id), sql`${payments.sessionKey} is not distinct from ${user.session}`);

// Buying -----------------------------------------------------------------------------------------------------------

/** The lock on the profile makes a double click find the payment the first click made. */
async function openPayment(tx: Tx, user: Buyer) {
  const [profile] = await tx.select({ name: profiles.fullName, vip: sql<boolean>`civitas_private.is_vip(${user.id}, ${user.session})` }).from(profiles).where(eq(profiles.id, user.id)).for("update");
  if (!profile) throw new AppError(404, "NO_PROFILE", "Akunmu belum siap. Muat ulang halamannya.");
  if (profile.vip) throw new AppError(409, "ALREADY_VIP", "Kamu sudah menjadi anggota VIP.");
  return profile.name;
}

export type Checkout = { paymentId: string; token: string; clientKey: string; scriptUrl: string };

/** A Snap token for VIP. An unpaid payment with at least an hour left is offered again instead of making another. */
export async function startCheckout(user: Buyer): Promise<Checkout> {
  const config = midtransConfig();
  if (!config) throw new AppError(503, "PAYMENT_DISABLED", "Pembayaran belum diaktifkan di situs ini.");
  const opened = await asServer(async (tx) => {
    const name = await openPayment(tx, user);
    const [waiting] = await tx.select().from(payments).where(and(own(user), eq(payments.status, "PENDING"), eq(payments.amountIdr, BigInt(VIP_PRICE_IDR)), sql`${payments.snapToken} is not null and ${payments.expiresAt} > now() + interval '1 hour'`)).orderBy(desc(payments.createdAt)).limit(1);
    if (waiting) return { name, payment: waiting };
    const [payment] = await tx.insert(payments).values({ userId: user.id, sessionKey: user.session, midtransOrderId: newOrderId(), amountIdr: BigInt(VIP_PRICE_IDR), expiresAt: sql`now() + make_interval(hours => ${HOURS})` }).returning();
    return { name, payment: payment! };
  });
  const { payment, name } = opened;
  const base = { paymentId: payment.id, clientKey: config.clientKey, scriptUrl: snapScriptUrl(config) };
  if (payment.snapToken) return { ...base, token: payment.snapToken };
  try {
    // Outside the transaction: waiting for Midtrans must not hold a database connection.
    const token = await createSnapToken(config, { orderId: payment.midtransOrderId, amount: VIP_PRICE_IDR, hours: HOURS, item: "CivitasCAT VIP", customer: { name, email: user.email }, finishUrl: appUrl("/dashboard/vip"), notificationUrl: appUrl("/api/webhooks/midtrans") });
    await asServer((tx) => tx.update(payments).set({ snapToken: token }).where(eq(payments.id, payment.id)));
    return { ...base, token };
  } catch (error) {
    // Nobody can pay an order without a token, so it does not stay in the history.
    await asServer((tx) => tx.delete(payments).where(and(eq(payments.id, payment.id), eq(payments.status, "PENDING")))).catch(() => undefined);
    throw error;
  }
}

/** Newest first. Attempts that ended without money are left out. */
export const loadPayments = (user: Buyer) =>
  asUser(user, (tx) => tx.select({ id: payments.id, orderId: payments.midtransOrderId, amount: payments.amountIdr, status: payments.status, type: payments.paymentType, paidAt: payments.paidAt, createdAt: payments.createdAt, expiresAt: payments.expiresAt })
    .from(payments).where(sql`${payments.status} in ('SETTLEMENT', 'REFUNDED') or (${payments.status} = 'PENDING' and ${payments.expiresAt} > now())`).orderBy(desc(payments.createdAt)).limit(10));

// Notifications ----------------------------------------------------------------------------------------------------

const notification = z.object({
  order_id: z.string().min(1).max(128),
  status_code: z.string().min(1).max(5),
  gross_amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  transaction_id: z.string().min(1).max(100),
  transaction_status: z.string().min(1).max(40),
  fraud_status: z.string().max(40).optional(),
  payment_type: z.string().max(40).optional(),
});
type Notification = z.infer<typeof notification>;
export type Handled = "processed" | "duplicate" | "ignored";

export type Outcome = "PAID" | "EXPIRED" | "CANCELLED" | "REFUNDED" | null;
/** Midtrans statuses, reduced to what changes a payment. A partial refund is recorded and changes nothing. */
export function outcomeOf(status: string, fraud?: string): Outcome {
  switch (status) {
    case "settlement": return "PAID";
    // A card capture under review is not money yet: it waits for a later settlement.
    case "capture": return fraud === undefined || fraud === "accept" ? "PAID" : null;
    case "expire": return "EXPIRED";
    case "cancel":
    case "deny":
    case "failure": return "CANCELLED";
    case "refund":
    case "chargeback": return "REFUNDED";
    default: return null;
  }
}

/** VIP follows from the payments: it stays as long as one of them is still paid. */
const refreshVip = (tx: Tx, userId: string) =>
  tx.execute(sql`update civitas.profiles set is_pro = exists (select from civitas.payments where user_id = ${userId} and session_key is null and status = 'SETTLEMENT') where id = ${userId}`);

/**
 * Applies one status report. The payment's row is locked, so copies are handled one after the other, and the report is
 * recorded in the same transaction that changes the payment: either both happened, or neither.
 */
async function apply(n: Notification): Promise<Handled> {
  return asServer(async (tx) => {
    const [payment] = await tx.select().from(payments).where(eq(payments.midtransOrderId, n.order_id)).for("update");
    // Midtrans also sends test notifications from its dashboard. Answering 200 stops it from repeating them.
    if (!payment) {
      log("info", "payment.unknown_order", { orderId: n.order_id, status: n.transaction_status });
      return "ignored";
    }
    if (Number(n.gross_amount) !== Number(payment.amountIdr)) {
      log("error", "payment.amount_mismatch", { orderId: n.order_id });
      throw new AppError(400, "AMOUNT_MISMATCH", "Nominal pembayaran tidak sesuai.");
    }
    const recorded = await tx.execute(sql`
      insert into civitas_private.webhook_events (transaction_id, transaction_status, order_id, payment_type) values (${n.transaction_id}, ${n.transaction_status}, ${n.order_id}, ${n.payment_type ?? null})
      on conflict (transaction_id, transaction_status) do nothing returning id`);
    if (!recorded.length) return "duplicate";

    const outcome = outcomeOf(n.transaction_status, n.fraud_status);
    const type = n.payment_type ? { paymentType: n.payment_type } : {};
    if (outcome === "PAID" && payment.status !== "REFUNDED") {
      // Also after "expired": reports can arrive in the wrong order, and money that came in counts.
      await tx.update(payments).set({ ...type, status: "SETTLEMENT", paidAt: payment.paidAt ?? new Date() }).where(eq(payments.id, payment.id));
    } else if (outcome === "REFUNDED") {
      await tx.update(payments).set({ status: "REFUNDED" }).where(eq(payments.id, payment.id));
    } else if (outcome === "CANCELLED") {
      // Midtrans can take back a settlement too.
      if (payment.status !== "REFUNDED") await tx.update(payments).set({ status: "CANCELLED" }).where(eq(payments.id, payment.id));
    } else if (outcome === "EXPIRED") {
      if (payment.status === "PENDING") await tx.update(payments).set({ status: "EXPIRED" }).where(eq(payments.id, payment.id));
    } else if (n.payment_type) {
      await tx.update(payments).set(type).where(eq(payments.id, payment.id));
    }
    // A demo visitor's payment counts for their session only. is_vip() reads it from there.
    if (payment.sessionKey === null) await refreshVip(tx, payment.userId);
    log("info", "payment.updated", { orderId: n.order_id, status: n.transaction_status });
    return "processed";
  });
}

/** A notification as it came in. The signature proves that Midtrans sent it and that nobody changed the order or the amount. */
export async function handleNotification(rawBody: string, secret: string | undefined = midtransConfig()?.signatureKey): Promise<Handled> {
  if (!secret) throw new AppError(503, "PAYMENT_DISABLED", "Pembayaran belum diaktifkan.");
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new AppError(400, "INVALID_JSON", "Format data tidak valid.");
  }
  const parsed = notification.extend({ signature_key: z.string().min(1).max(256) }).safeParse(body);
  if (!parsed.success) {
    // Field names only, never values, so a rejected notification can be understood from the log.
    log("warn", "payment.invalid_notification", { problems: parsed.error.issues.map((i) => i.path.join(".")) });
    throw new AppError(400, "INVALID_NOTIFICATION", "Notifikasi tidak lengkap.");
  }
  const { signature_key: signature, ...n } = parsed.data;
  if (!verifySignature({ orderId: n.order_id, statusCode: n.status_code, grossAmount: n.gross_amount, signature }, secret)) {
    log("warn", "payment.bad_signature", { orderId: n.order_id });
    throw new AppError(401, "INVALID_SIGNATURE", "Tanda tangan notifikasi tidak cocok.");
  }
  return apply(n);
}

/**
 * Asks Midtrans about one payment, for when its notification is late or lost. The answer comes over our own request with
 * our own key, so it needs no signature, and goes through the same code as a notification.
 */
export async function checkPayment(user: Buyer, paymentId: string): Promise<{ status: string }> {
  const find = () => asUser(user, async (tx) => (await tx.select({ orderId: payments.midtransOrderId, status: payments.status }).from(payments).where(eq(payments.id, paymentId)))[0]);
  const payment = await find();
  if (!payment) throw new AppError(404, "NO_PAYMENT", "Pembayaran ini tidak ditemukan.");
  const config = midtransConfig();
  if (payment.status !== "PENDING" || !config) return { status: payment.status };
  const answer = await fetchStatus(config, payment.orderId);
  if (!answer) return { status: "PENDING" };
  const n = notification.safeParse(answer);
  if (!n.success || n.data.order_id !== payment.orderId) {
    log("warn", "payment.unreadable_status", { orderId: payment.orderId });
    throw new AppError(502, "PAYMENT_UNAVAILABLE", "Midtrans memberi jawaban yang tidak bisa dibaca. Coba lagi sebentar lagi.");
  }
  await apply(n.data);
  return { status: (await find())?.status ?? "PENDING" };
}

/**
 * The demo's one-click payment: the two notifications a real QRIS payment produces, signed and handed to the code that
 * handles real ones. Only for the demo account, where VIP belongs to one visit and is worth nothing. Without Midtrans
 * keys the signature is made with a secret that exists for this call only.
 */
export async function simulatePayment(user: Buyer): Promise<{ results: Handled[] }> {
  if (!user.isDemo || !user.session) throw new AppError(403, "DEMO_ONLY", "Simulasi pembayaran hanya untuk akun demo.");
  const orderId = await asServer(async (tx) => {
    await openPayment(tx, user);
    const [payment] = await tx.insert(payments).values({ userId: user.id, sessionKey: user.session, midtransOrderId: newOrderId(), amountIdr: BigInt(VIP_PRICE_IDR), expiresAt: sql`now() + interval '1 hour'` }).returning({ orderId: payments.midtransOrderId });
    return payment!.orderId;
  });
  const secret = midtransConfig()?.signatureKey ?? randomBytes(32).toString("hex");
  const transactionId = `SIM-${randomUUID()}`;
  const results: Handled[] = [];
  for (const [status, code] of [["pending", "201"], ["settlement", "200"]] as const) {
    const amount = `${VIP_PRICE_IDR}.00`;
    results.push(await handleNotification(JSON.stringify({ order_id: orderId, status_code: code, gross_amount: amount, transaction_id: transactionId, transaction_status: status, payment_type: "simulasi", fraud_status: "accept", signature_key: signatureFor(orderId, code, amount, secret) }), secret));
  }
  return { results };
}
