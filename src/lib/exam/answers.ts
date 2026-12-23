import { z } from "zod";

/** What the exam room sends. The most a package can hold is 200 questions, and an exam lasts at most four hours. */
export const answerInput = z.object({
  answers: z.array(z.object({ questionId: z.uuid(), optionId: z.uuid().nullable(), flagged: z.boolean(), seconds: z.number().int().min(0).max(14_400) })).max(200)
    .refine((list) => new Set(list.map((a) => a.questionId)).size === list.length, "The same question twice"),
  tabSwitches: z.number().int().min(0).max(10_000),
});
export type AnswerInput = z.infer<typeof answerInput>;
