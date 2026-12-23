import "server-only";
import { sql } from "drizzle-orm";
import { asServer } from "../db/client";
import { log } from "../log";
import { redis } from "../redis";
import { skbSlots } from "./scoring";

export type RankedScore = { tkp: number; tiu: number; total: number };

/**
 * One number that sorts the way BKN ranks: by total, then TKP, then TIU. TWK needs no digits of its own, because it is
 * what remains of the total. The largest value is 550,225,175, far below what a Redis score can hold exactly.
 */
export const rankKey = ({ total, tkp, tiu }: RankedScore) => total * 1_000_000 + tkp * 1000 + tiu;
export const totalOf = (key: number) => Math.floor(key / 1_000_000);

const NATIONAL = "civitas:leaderboard:national";
const VERSION = "civitas:leaderboard:version";
const formationKey = (id: string) => `civitas:leaderboard:formation:${id}`;

type Row = { member: string; formation_id: string | null; tkp: number; tiu: number; total: number; passed: boolean };

/**
 * Fills Redis from PostgreSQL when the bank has changed or Redis lost its data. Everything goes in one MULTI, so nobody
 * reads a half-filled leaderboard, and two servers doing it at once write the same thing twice.
 */
export async function syncLeaderboards(version: string): Promise<boolean> {
  const store = redis();
  if (!store || (await store.get(VERSION)) === version) return false;
  const rows = await asServer((tx) => tx.execute<Row>(sql`
    select member, formation_id, score_tkp as tkp, score_tiu as tiu, score_twk + score_tiu + score_tkp as total, passed from civitas_private.standings`));
  const entry = (r: Row) => ({ score: rankKey(r), member: r.member });
  // Only those above the passing grade compete for a formation's places.
  const byFormation = Map.groupBy(rows.filter((r) => r.passed && r.formation_id), (r) => r.formation_id!);
  const known = await store.keys(formationKey("*"));
  const multi = store.multi();
  for (const key of [NATIONAL, ...known]) multi.del(key);
  for (const [key, list] of [[NATIONAL, rows] as const, ...[...byFormation].map(([id, list]) => [formationKey(id), list] as const)]) {
    const [first, ...rest] = list.map(entry);
    if (first) multi.zadd(key, first, ...rest);
  }
  multi.set(VERSION, version);
  await multi.exec();
  return true;
}

/** Adds a finished exam. GT keeps the better result when someone does worse the second time. */
export async function recordScore(userId: string, score: RankedScore, formationId: string | null, passed: boolean) {
  const store = redis();
  if (!store) return;
  try {
    const entry = { score: rankKey(score), member: `user:${userId}` };
    await store.zadd(NATIONAL, { gt: true }, entry);
    if (passed && formationId) await store.zadd(formationKey(formationId), { gt: true }, entry);
  } catch (error) {
    // PostgreSQL has the result. Dropping the version makes the next visit rebuild the ranking from it.
    log("warn", "leaderboard.record_failed", { error });
    await store.del(VERSION).catch(() => undefined);
  }
}

export type Place = { rank: number; participants: number };
export type Standing = { national: Place; formation: (Place & { slots: number; /** Total of the last one who still goes on to SKB, or null while places are free. */ lastTotal: number | null }) | null };

/** Where a score stands. Equal scores share a rank, which ZREVRANK would not do: it sorts ties by name. */
export async function standingOf(score: RankedScore, formation: { id: string; quota: number } | null): Promise<Standing> {
  const { national, formation: chosen } = await readStanding(score, formation);
  // Someone looking at a formation they did not sit the exam for is not in its list yet, but counts as one more.
  const including = <T extends Place>(place: T): T => ({ ...place, participants: Math.max(place.participants, place.rank) });
  return { national: including(national), formation: chosen && including(chosen) };
}

async function readStanding(score: RankedScore, formation: { id: string; quota: number } | null): Promise<Standing> {
  const slots = formation ? skbSlots(formation.quota) : 0;
  const store = redis();
  if (store) {
    try {
      const above = `(${rankKey(score)}` as const;
      const pipeline = store.pipeline().zcount(NATIONAL, above, "+inf").zcard(NATIONAL);
      if (formation) pipeline.zcount(formationKey(formation.id), above, "+inf").zcard(formationKey(formation.id)).zrange(formationKey(formation.id), slots - 1, slots - 1, { rev: true, withScores: true });
      const [nationalAbove, nationalAll, formationAbove, formationAll, last] = await pipeline.exec<[number, number, number, number, (string | number)[]]>();
      if (Number(nationalAll) > 0) {
        return {
          national: { rank: Number(nationalAbove) + 1, participants: Number(nationalAll) },
          formation: formation && { rank: Number(formationAbove) + 1, participants: Number(formationAll), slots, lastTotal: last?.[1] === undefined ? null : totalOf(Number(last[1])) },
        };
      }
    } catch (error) {
      log("warn", "leaderboard.read_failed", { error });
    }
  }
  return countInPostgres(score, formation && { ...formation, slots });
}

async function countInPostgres(score: RankedScore, formation: { id: string; slots: number } | null): Promise<Standing> {
  const key = rankKey(score);
  const place = sql`(count(*) filter (where key > ${key}))::int + 1 as rank, count(*)::int as participants`;
  const keyed = sql`select formation_id, passed, (score_twk + score_tiu + score_tkp) * 1000000 + score_tkp * 1000 + score_tiu as key from civitas_private.standings`;
  return asServer(async (tx) => {
    const [national] = await tx.execute<Place>(sql`select ${place} from (${keyed}) s`);
    if (!formation) return { national: national!, formation: null };
    const mine = sql`(select key from (${keyed}) s where formation_id = ${formation.id} and passed) f`;
    const [own] = await tx.execute<Place>(sql`select ${place} from ${mine}`);
    const [last] = await tx.execute<{ key: number }>(sql`select key from ${mine} order by key desc offset ${formation.slots - 1} limit 1`);
    return { national: national!, formation: { ...own!, slots: formation.slots, lastTotal: last ? totalOf(Number(last.key)) : null } };
  });
}
