import { z } from "zod";

export const diagnosisSchema = z.object({
  summary: z.string().min(20).max(600).describe("Two or three sentences: what this result says about the candidate"),
  priorities: z.array(z.object({
    topic: z.string().describe("Copied exactly from the list of topics"),
    problem: z.string().min(10).max(400).describe("One or two sentences: what probably goes wrong in this topic, judging by the points and the time"),
    practice: z.string().min(10).max(400).describe("One or two sentences: a concrete way to practise it"),
  })).min(1).max(3),
  habit: z.string().min(10).max(400).describe("One or two sentences about time, empty answers or the order of working"),
});
export type Diagnosis = z.infer<typeof diagnosisSchema>;
