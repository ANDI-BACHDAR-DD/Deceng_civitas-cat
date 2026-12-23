import { z } from "zod";
import { answerInput } from "@/lib/exam/answers";
import { submitExam } from "@/lib/exam/engine";
import { json, memberRoute } from "@/lib/http";

/** Ends the exam. The last answers come with it, so nothing can be lost between saving and submitting. */
export const POST = memberRoute("exam-submit", async (user, request, { params }: RouteContext<"/api/exams/[attemptId]/submit">) =>
  json(await submitExam(user, z.uuid().parse((await params).attemptId), answerInput.parse(await request.json()))));
