import { z } from "zod";
import { SUBTESTS } from "@/lib/bank/types";
import { json, memberRoute } from "@/lib/http";
import { drillFor } from "@/lib/practice/drill";
import { clientIp } from "@/lib/rate-limit";

// Writing the questions and then solving them are two long requests to the AI.
export const maxDuration = 120;

const body = z.object({ subtest: z.enum(SUBTESTS), topic: z.string().min(2).max(60) });

export const POST = memberRoute("ai-drill", async (user, request) => {
  const { subtest, topic } = body.parse(await request.json());
  return json(await drillFor(user, subtest, topic, clientIp(request.headers)));
});
