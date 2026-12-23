import { z } from "zod";
import { json, memberRoute } from "@/lib/http";
import { retryMistake } from "@/lib/practice/mistakes";

/** Answers one question of the bank again, and brings its key. */
export const POST = memberRoute("mistake-retry", async (user, request, { params }: RouteContext<"/api/mistakes/[questionId]">) => {
  const { optionId } = z.object({ optionId: z.uuid() }).parse(await request.json());
  return json(await retryMistake(user, z.uuid().parse((await params).questionId), optionId));
});
