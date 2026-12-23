import "server-only";
import { sql } from "drizzle-orm";
import { asServer } from "../db/client";
import { rankKey, totalOf, type RankedScore } from "./leaderboard";

export type Chance = { rank: number; participants: number; slots: number; lastTotal: number | null; inside: boolean };

/** Where one score would stand at every formation, for people who are choosing between them. */
export async function chancesFor(score: RankedScore, quotas: ReadonlyMap<string, number>): Promise<Map<string, Chance>> {
  const rows = await asServer((tx) => tx.execute<{ formation_id: string; above: number; participants: number; last_key: string | null }>(sql`select * from civitas_private.chances(${rankKey(score)})`));
  return new Map(rows.map((r) => {
    const slots = (quotas.get(r.formation_id) ?? 0) * 3;
    return [r.formation_id, { rank: r.above + 1, participants: r.participants, slots, lastTotal: r.last_key === null ? null : totalOf(Number(r.last_key)), inside: r.above < slots }];
  }));
}
