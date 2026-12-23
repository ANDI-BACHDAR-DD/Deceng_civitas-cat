import type { formations } from "../db/schema";
import type { EducationLevel } from "../labels";
import type { Chance } from "./chances";
import { eligibility } from "./eligibility";

type Formation = typeof formations.$inferSelect;
export type FormationRow = Formation & { fit: ReturnType<typeof eligibility>; chance: Chance | undefined };
export const SORTS = { chance: "Peluang terbesar", ratio: "Persaingan terendah", quota: "Kuota terbanyak" } as const;
export type Sort = keyof typeof SORTS;

export const applicantsPerPlace = (f: Pick<Formation, "historicalApplicants" | "quotaCount">) => f.historicalApplicants / f.quotaCount;
/** How far a score is from the last place, in places. Positive is inside. */
const margin = (c: Chance | undefined) => (c ? (c.slots - c.rank) / c.slots : -Infinity);

export function searchFormations(list: Formation[], options: { query: string; region: string; onlyFitting: boolean; sort: Sort; level: EducationLevel | null; major: string | null; chances: ReadonlyMap<string, Chance> | null }): FormationRow[] {
  const words = options.query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = list.map((f) => ({ ...f, fit: eligibility(f, options.level, options.major), chance: options.chances?.get(f.id) }))
    .filter((f) => {
      const text = `${f.agencyName} ${f.positionTitle} ${f.placementRegion} ${f.requiredMajors.join(" ")}`.toLowerCase();
      return words.every((w) => text.includes(w)) && (!options.region || f.placementRegion === options.region) && (!options.onlyFitting || f.fit === "fits");
    });
  const order: Record<Sort, (a: FormationRow, b: FormationRow) => number> = {
    chance: (a, b) => margin(b.chance) - margin(a.chance), ratio: (a, b) => applicantsPerPlace(a) - applicantsPerPlace(b), quota: (a, b) => b.quotaCount - a.quotaCount,
  };
  // Without a score every margin is equal, so the ratio decides.
  return rows.sort((a, b) => (options.sort === "chance" && options.chances ? order.chance(a, b) : 0) || (options.sort === "quota" ? order.quota(a, b) : 0) || order.ratio(a, b));
}
