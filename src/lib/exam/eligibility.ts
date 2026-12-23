import type { EducationLevel } from "../db/schema";

const plain = (text: string) => text.toLowerCase().replace(/^(s-?[12]|d-?[34])\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Whether a degree fits a formation. Exact names only: a committee does not accept a major that merely sounds alike. */
export function eligibility(formation: { educationLevels: readonly EducationLevel[]; requiredMajors: readonly string[] }, level: EducationLevel | null, major: string | null): "fits" | "level" | "major" | "unknown" {
  if (!level || !major) return "unknown";
  if (!formation.educationLevels.includes(level)) return "level";
  return formation.requiredMajors.some((m) => plain(m) === plain(major)) ? "fits" : "major";
}
