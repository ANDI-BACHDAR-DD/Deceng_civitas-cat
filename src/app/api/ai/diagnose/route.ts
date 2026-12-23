import { z } from "zod";
import { json, memberRoute } from "@/lib/http";
import { diagnose } from "@/lib/practice/diagnose";
import { clientIp } from "@/lib/rate-limit";

export const maxDuration = 60;

export const POST = memberRoute("ai-diagnose", async (user, request) => {
  const { attemptId } = z.object({ attemptId: z.uuid() }).parse(await request.json());
  return json({ diagnosis: await diagnose(user, attemptId, clientIp(request.headers)) });
});
