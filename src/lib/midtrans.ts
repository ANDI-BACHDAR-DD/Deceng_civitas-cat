import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "./env";
import { AppError } from "./errors";
import { log } from "./log";

export type MidtransConfig = { serverKey: string; signatureKey: string; clientKey: string; production: boolean };

/** Null when Midtrans is not set up. Paying is then switched off, and the rest of the site still works. */
export function midtransConfig(): MidtransConfig | null {
  const { MIDTRANS_SERVER_KEY, MIDTRANS_SIGNATURE_KEY, NEXT_PUBLIC_MIDTRANS_CLIENT_KEY, MIDTRANS_IS_PRODUCTION } = env();
  if (!MIDTRANS_SERVER_KEY || !NEXT_PUBLIC_MIDTRANS_CLIENT_KEY) return null;
  return { serverKey: MIDTRANS_SERVER_KEY, signatureKey: MIDTRANS_SIGNATURE_KEY ?? MIDTRANS_SERVER_KEY, clientKey: NEXT_PUBLIC_MIDTRANS_CLIENT_KEY, production: MIDTRANS_IS_PRODUCTION === "true" };
}

const host = (config: MidtransConfig, name: "app" | "api") => `https://${name}.${config.production ? "" : "sandbox."}midtrans.com`;
export const snapScriptUrl = (config: MidtransConfig) => `${host(config, "app")}/snap/snap.js`;
const authorization = (config: MidtransConfig) => `Basic ${Buffer.from(`${config.serverKey}:`).toString("base64")}`;

/** Midtrans signs a notification with SHA-512 over these four values, exactly as sent, and the Signature Secret Key. */
export const signatureFor = (orderId: string, statusCode: string, grossAmount: string, secret: string) =>
  createHash("sha512").update(orderId + statusCode + grossAmount + secret).digest("hex");

/** Compared in constant time, so the response time says nothing about how much of a forged signature was right. */
export function verifySignature(input: { orderId: string; statusCode: string; grossAmount: string; signature: string }, secret: string): boolean {
  const expected = Buffer.from(signatureFor(input.orderId, input.statusCode, input.grossAmount, secret), "utf8");
  const given = Buffer.from(input.signature.toLowerCase(), "utf8");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** What sort of key this is, by its public prefix. Never any other part of it. */
export function keyKind(key: string): string {
  const kind = /^(SB-)?Mid-(server|client)-/.exec(key.trim())?.[0] ?? "no Midtrans key prefix";
  return /\s|["']/.test(key) ? `${kind}, with spaces or quotes` : kind;
}

type SnapRequest = { orderId: string; amount: number; hours: number; item: string; customer: { name: string; email: string }; finishUrl: string; notificationUrl: string };

/** Asks Midtrans for a Snap token, which opens the payment popup on the page. */
export async function createSnapToken(config: MidtransConfig, request: SnapRequest): Promise<string> {
  const body = {
    transaction_details: { order_id: request.orderId, gross_amount: request.amount },
    item_details: [{ id: "vip", name: request.item.slice(0, 50), price: request.amount, quantity: 1 }],
    customer_details: { first_name: request.customer.name.slice(0, 50), email: request.customer.email },
    enabled_payments: ["other_qris", "bca_va", "bni_va", "bri_va", "permata_va", "cimb_va"],
    expiry: { unit: "hour", duration: request.hours },
    callbacks: { finish: request.finishUrl },
  };
  const unavailable = () => new AppError(502, "PAYMENT_UNAVAILABLE", "Pembayaran belum bisa dibuat. Coba lagi sebentar lagi.");
  let response: Response;
  try {
    response = await fetch(`${host(config, "app")}/snap/v1/transactions`, {
      method: "POST",
      // One merchant account has a single notification URL, and another app may use it. This header sets it per payment.
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: authorization(config), "X-Override-Notification": request.notificationUrl },
      body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    log("error", "midtrans.unreachable", { error });
    throw unavailable();
  }
  const data = (await response.json().catch(() => ({}))) as { token?: string; error_messages?: string[] };
  if (!response.ok || !data.token) {
    // 401 means the server key is wrong. Its kind says which mistake was made, and is no secret.
    log("error", "midtrans.snap_failed", { status: response.status, messages: data.error_messages, ...(response.status === 401 && { key: keyKind(config.serverKey) }) });
    throw unavailable();
  }
  return data.token;
}

/** Asks Midtrans how a payment stands. Null while nobody has chosen a way to pay: Midtrans does not know the order yet. */
export async function fetchStatus(config: MidtransConfig, orderId: string): Promise<unknown> {
  try {
    const response = await fetch(`${host(config, "api")}/v2/${encodeURIComponent(orderId)}/status`, { headers: { Accept: "application/json", Authorization: authorization(config) }, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const data = (await response.json()) as { status_code?: string };
    // The reason is in the body. Some errors come with HTTP 200.
    if (response.status === 404 || data.status_code === "404") return null;
    if (!response.ok || !/^2/.test(data.status_code ?? "")) {
      // An expired payment answers 407 and is still an answer.
      if (data.status_code === "407") return data;
      throw new Error(`Midtrans answered ${response.status}, status_code ${data.status_code}`);
    }
    return data;
  } catch (error) {
    log("warn", "midtrans.status_failed", { error });
    throw new AppError(502, "PAYMENT_UNAVAILABLE", "Midtrans belum bisa dihubungi. Coba periksa lagi sebentar lagi.");
  }
}
