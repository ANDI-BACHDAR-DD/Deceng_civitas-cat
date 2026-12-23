import { FORMATIONS } from "../bank/formations";
import { stableId } from "../bank/index";
import { createRandom } from "../random";

export type Participant = { id: string; formation: string; twk: number; tiu: number; tkp: number };
let list: Participant[] | undefined;

/** Invented competitors for every formation, the same ones every time. Real people join them once they finish a full tryout. */
export function simulatedParticipants(): Participant[] {
  if (list) return list;
  const random = createRandom(2026);
  // Three dice make a hill instead of a flat line: most people in the middle, few at the ends.
  const around = (middle: number, spread: number) => middle + (random.next() + random.next() + random.next() - 1.5) * spread;
  const clamp = (value: number, max: number, step: number) => Math.min(max, Math.max(0, Math.round(value / step) * step));
  return (list = FORMATIONS.flatMap((f) => Array.from({ length: 60 + f.quota * 12 }, (_, i) => {
    // Someone well prepared tends to do well in all three.
    const level = around(0, 1);
    return {
      id: stableId(`participant:${f.id}:${i}`), formation: f.id,
      twk: clamp(around(80 + level * 30, 45), 150, 5), tiu: clamp(around(92 + level * 45, 55), 175, 5), tkp: clamp(around(173 + level * 14, 28), 225, 1),
    };
  })));
}
