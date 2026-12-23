import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { answerInput } from "@/lib/exam/answers";
import { saveAnswers } from "@/lib/exam/engine";
import { route } from "@/lib/http";

/** Stores what changed since the last call. An empty list is allowed: it is how the room asks for the real time. */
export const POST = route("exam-answer", async (request, { params }: RouteContext<"/api/exams/[attemptId]/answer">) => {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesimu sudah berakhir. Masuk lagi.");
  const attemptId = z.uuid().parse((await params).attemptId);
  return Response.json({ ok: true, ...(await saveAnswers(user, attemptId, answerInput.parse(await request.json()))) }, { headers: { "Cache-Control": "no-store" } });
});
