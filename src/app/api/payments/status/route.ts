import { z } from "zod";
import { json, memberRoute } from "@/lib/http";
import { checkPayment } from "@/lib/payments";
import { rateLimit } from "@/lib/rate-limit";

export const POST = memberRoute("payment-status", async (user, request) => {
  const { paymentId } = z.object({ paymentId: z.uuid() }).parse(await request.json());
  await rateLimit("payment-status", `${user.id}:${user.session ?? ""}`, 60, 600);
  return json(await checkPayment(user, paymentId));
});
