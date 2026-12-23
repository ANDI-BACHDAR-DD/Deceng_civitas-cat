import type { Place } from "@/lib/exam/leaderboard";
import { Ladder } from "./ladder";

/** Where a person stands for their formation, with what the colours mean. */
export const FormationStanding = ({ place }: { place: Place & { slots: number } }) => (
  <div className="mt-8">
    <Ladder rank={place.rank} participants={place.participants} slots={place.slots} />
    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
      <span className="flex items-center gap-2"><span className="size-3 bg-print" />{place.slots} tempat SKB</span>
      <span className="flex items-center gap-2"><span className="size-3 bg-part ring-1 ring-pencil" />Kamu</span>
      <span className="flex items-center gap-2"><span className="size-3 bg-line" />Lolos ambang batas, tidak ikut SKB</span>
    </div>
  </div>
);
