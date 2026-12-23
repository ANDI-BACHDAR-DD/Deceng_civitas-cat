import { SUBTESTS, type Subtest } from "@/lib/bank/types";
import { SUBTEST_NAME } from "@/lib/labels";
import { isSlow, type TopicResult } from "@/lib/practice/analysis";
import { cn, formatDuration } from "@/lib/utils";
import { RadarLegend, TopicRadar } from "./topic-radar";

type Earlier = { subtest: Subtest; topic: string; share: number }[];

/** One exam by topic: the shape in a radar per subtest, and every number in a table. */
export function TopicAnalysis({ topics, earlier, minutes, questions }: { topics: TopicResult[]; earlier: Earlier; minutes: number; questions: number }) {
  const groups = [...Map.groupBy(topics, (t) => t.subtest)].sort(([a], [b]) => SUBTESTS.indexOf(a) - SUBTESTS.indexOf(b));
  const before = (t: TopicResult) => earlier.find((e) => e.subtest === t.subtest && e.topic === t.topic)?.share;
  // With one question per topic a radar only jumps between 0 and 100.
  const shaped = groups.filter(([, list]) => list.length >= 3 && list.some((t) => t.questions > 1));
  return (
    <section>
      <h2 className="text-2xl font-bold tracking-tight">Analisis per topik</h2>
      <p className="mt-1 max-w-2xl text-muted">Persentase poin yang kamu dapat di setiap topik, dan rata-rata waktu per soal. Paket ini memberi waktu {formatDuration(Math.round((minutes * 60) / questions))} per soal.</p>
      {shaped.length > 0 && (
        <div className="mt-6">
          {earlier.length > 0 && <RadarLegend />}
          <div className="mt-4 grid gap-x-6 gap-y-8 md:grid-cols-2 xl:grid-cols-3">
            {shaped.map(([subtest, list]) => <TopicRadar key={subtest} name={SUBTEST_NAME[subtest]} points={list.toSorted((a, b) => a.topic.localeCompare(b.topic)).map((t) => ({ topic: t.topic, now: t.share, ...(before(t) !== undefined && { before: before(t)! }) }))} />)}
          </div>
        </div>
      )}
      <div className="mt-8 grid items-start gap-x-14 gap-y-8 lg:grid-cols-2">
        {groups.map(([subtest, list]) => (
          <table key={subtest} className="w-full text-left">
            <caption className="pb-2 text-left font-semibold">{SUBTEST_NAME[subtest]}</caption>
            <thead className="text-sm text-muted"><tr className="border-b-2 border-print"><th scope="col" className="py-2 pr-3 font-medium">Topik</th><th scope="col" className="py-2 pr-3 text-right font-medium">Poin</th><th scope="col" className="w-1/4 py-2 pr-3 font-medium"><span className="sr-only">Persentase poin</span></th><th scope="col" className="py-2 text-right font-medium">Per soal</th></tr></thead>
            <tbody>{list.map((t) => {
              const slow = isSlow(t.seconds, minutes, questions);
              return (
                <tr key={t.topic} className="border-b">
                  <th scope="row" className="py-2.5 pr-3 leading-tight font-medium">{t.topic}</th>
                  <td className="py-2.5 pr-3 text-right whitespace-nowrap">{t.points} / {t.max}</td>
                  <td className="py-2.5 pr-3"><div className="flex items-center gap-2"><div className="h-2.5 min-w-10 flex-1 rounded-sm bg-print-soft"><div className="h-full rounded-sm bg-print" style={{ width: `${t.share}%` }} /></div><span className="w-10 text-right text-sm">{t.share}%</span></div></td>
                  <td className={cn("py-2.5 text-right whitespace-nowrap", slow && "font-bold")}>{t.seconds} dtk{slow && <span className="block text-sm font-medium text-danger">lambat</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        ))}
      </div>
    </section>
  );
}
