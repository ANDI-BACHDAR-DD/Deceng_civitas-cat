import { json, memberRoute } from "@/lib/http";
import { simulatePayment } from "@/lib/payments";
import { rateLimit } from "@/lib/rate-limit";

export const POST = memberRoute("payment-simulate", async (user) => {
  await rateLimit("payment-simulate", `${user.id}:${user.session ?? ""}`, 10, 3600);
  return json(await simulatePayment(user));
});
