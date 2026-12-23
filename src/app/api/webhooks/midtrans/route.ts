import { json, route } from "@/lib/http";
import { handleNotification } from "@/lib/payments";

/**
 * Midtrans repeats a notification until it gets a 2xx, so a copy or an unknown order is answered 200. A wrong signature
 * or amount gets a 4xx, and anything unexpected a 500, so Midtrans tries again later.
 */
export const POST = route("midtrans-webhook", async (request) => {
  const text = await request.text();
  if (text.length > 64 * 1024) return Response.json({ ok: false }, { status: 413 });
  return json({ result: await handleNotification(text) });
});
