import { ensureProfile } from "@/lib/auth";
import { json, memberRoute } from "@/lib/http";
import { startCheckout } from "@/lib/payments";
import { rateLimit } from "@/lib/rate-limit";

export const POST = memberRoute("payment-start", async (user) => {
  await rateLimit("payment-start", `${user.id}:${user.session ?? ""}`, 10, 3600);
  await ensureProfile(user);
  return json(await startCheckout(user));
});
