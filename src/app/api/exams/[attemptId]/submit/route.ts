import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { answerInput } from "@/lib/exam/answers";
import { submitExam } from "@/lib/exam/engine";
import { route } from "@/lib/http";

/** Ends the exam. The last answers come with it, so nothing can be lost between saving and submitting. */
export const POST = route("exam-submit", async (request, { params }: RouteContext<"/api/exams/[attemptId]/submit">) => {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesimu sudah berakhir. Masuk lagi.");
  const attemptId = z.uuid().parse((await params).attemptId);
  return Response.json({ ok: true, ...(await submitExam(user, attemptId, answerInput.parse(await request.json()))) }, { headers: { "Cache-Control": "no-store" } });
});
