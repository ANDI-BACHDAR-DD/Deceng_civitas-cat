import { cn } from "@/lib/utils";

/**
 * Everyone above the passing grade, best on the left, as a row of ticks. The dark ones go on to SKB. Very long rows are
 * thinned out, but the person's own tick and the edge of the places stay where they belong.
 */
export function Ladder({ rank, participants, slots }: { rank: number; participants: number; slots: number }) {
  const shown = Math.min(participants, 120);
  const at = (place: number) => Math.min(shown, Math.max(1, Math.round((place / participants) * shown)));
  const edge = slots >= participants ? shown : at(slots);
  const own = rank <= slots ? Math.min(at(rank), edge) : Math.max(at(rank), edge + 1);
  return (
    <div role="img" aria-label={`Peringkat ${rank} dari ${participants} peserta yang lolos ambang batas. ${slots} teratas berhak ikut SKB.`} className="flex h-14 items-end gap-px sm:gap-0.5">
      {Array.from({ length: shown }, (_, i) => i + 1).map((n) => (
        <span key={n} className={cn("min-w-0 flex-1 rounded-t-[1px]", n === own ? "h-full bg-part ring-1 ring-pencil" : n <= edge ? "h-8 bg-print" : "h-8 bg-line")} />
      ))}
    </div>
  );
}
