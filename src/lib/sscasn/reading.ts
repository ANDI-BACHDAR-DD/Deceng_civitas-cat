import { z } from "zod";
import type { DocumentKind } from "./documents";

/**
 * What the AI may say about a document: only what can be seen on it. Whether that is good enough is decided in judge.ts,
 * so a sentence hidden in a letter can at worst change what was read, never the verdict itself.
 */
const text = (what: string) => z.string().nullable().describe(`${what} Null when it is not on the document.`);
const common = {
  legible: z.boolean().describe("True when the important text can be read without guessing."),
  complete: z.boolean().describe("True when no edge is cut off and nothing covers the text."),
  name: text("Full name of the person the document belongs to, exactly as printed."),
};
export const READINGS = {
  ktp: z.object({ isIdentityCard: z.boolean().describe("True for an identity card, also when it is marked as an example."), ...common }),
  transcript: z.object({
    isTranscript: z.boolean().describe("True for an academic transcript with courses and grades. False for a diploma or anything else."), ...common,
    level: z.enum(["SMA", "D3", "D4", "S1", "S2", "OTHER"]).nullable().describe("Degree level. Sarjana is S1, Magister is S2, Sarjana Terapan is D4, Ahli Madya is D3."),
    major: text("Study programme without the degree level, as printed."),
  }),
  letter: z.object({
    isApplicationLetter: z.boolean(), ...common,
    addressee: text("The agency the letter is addressed to, as printed, without the city."),
    position: text("The position applied for, as printed."),
    hasStatement: z.boolean().describe("True when the letter itself contains the applicant's formal statements, for example about never having been convicted or dismissed."),
    signed: z.boolean().describe("True when there is a handwritten or digital signature of the applicant."),
    stamp: z.enum(["NONE", "ELECTRONIC", "PAPER"]).describe("Duty stamp (meterai). ELECTRONIC has a QR code. An example stamp counts as a stamp."),
    signatureOnStamp: z.enum(["NONE", "PARTLY", "FULLY"]).describe("How much of the signature lies on top of the stamp. NONE when they are side by side."),
  }),
} as const satisfies Record<DocumentKind, z.ZodType>;
export type Readings = { [K in DocumentKind]: z.infer<(typeof READINGS)[K]> };
