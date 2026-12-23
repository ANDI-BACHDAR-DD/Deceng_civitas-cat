import type { PassingGrade } from "@/lib/exam/scoring";
import { SUBTEST_NAME } from "@/lib/labels";
import { cn } from "@/lib/utils";

type Row = { subtest: "TWK" | "TIU" | "TKP"; score: number; max: number; limit: number | null };
export const scoreRows = (scores: PassingGrade, counts: PassingGrade, limits: PassingGrade | null): Row[] =>
  (["twk", "tiu", "tkp"] as const).map((key) => ({ subtest: key.toUpperCase() as Row["subtest"], score: scores[key], max: counts[key] * 5, limit: limits?.[key] ?? null }));

/** Each subtest against its own maximum, with a line where the passing grade is. */
export const ScoreBars = ({ rows }: { rows: Row[] }) => (
  <dl className="space-y-4">
    {rows.map(({ subtest, score, max, limit }) => {
      const short = limit !== null && score < limit;
      return (
        <div key={subtest}>
          <dt className="flex items-baseline gap-2"><span className="font-semibold">{subtest}</span><span className="text-sm text-muted max-sm:hidden">{SUBTEST_NAME[subtest]}</span>
            <span className="num ml-auto text-xl font-bold">{score}</span></dt>
          <dd>
            <div className="relative mt-1 h-3 rounded-sm bg-print-soft">
              <div className={cn("h-full rounded-sm", short ? "bg-danger" : "bg-print")} style={{ width: `${(score / max) * 100}%` }} />
              {limit !== null && <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(limit / max) * 100}%` }} />}
            </div>
            {limit !== null && <p className="num mt-1 text-sm text-muted">{short ? `Kurang ${limit - score} poin dari ambang batas ${limit}` : `Ambang batas ${limit}, lebih ${score - limit} poin`}</p>}
          </dd>
        </div>
      );
    })}
  </dl>
);
