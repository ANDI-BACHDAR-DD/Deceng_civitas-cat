import { z } from "zod";
import { answerInput } from "@/lib/exam/answers";
import { saveAnswers } from "@/lib/exam/engine";
import { json, memberRoute } from "@/lib/http";

/** Stores what changed since the last call. An empty list is allowed: it is how the room asks for the real time. */
export const POST = memberRoute("exam-answer", async (user, request, { params }: RouteContext<"/api/exams/[attemptId]/answer">) =>
  json(await saveAnswers(user, z.uuid().parse((await params).attemptId), answerInput.parse(await request.json()))));
