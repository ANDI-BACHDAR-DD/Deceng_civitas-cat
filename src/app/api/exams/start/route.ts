import { z } from "zod";
import { ensureProfile } from "@/lib/auth";
import { ensureBank } from "@/lib/bank/load";
import { startExam } from "@/lib/exam/engine";
import { json, memberRoute } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const POST = memberRoute("exam-start", async (user, request) => {
  const { packageId } = z.object({ packageId: z.uuid() }).parse(await request.json());
  await rateLimit("exam-start", `${user.id}:${user.session ?? ""}`, 30, 3600);
  await ensureBank();
  await ensureProfile(user);
  return json(await startExam(user, packageId));
});
