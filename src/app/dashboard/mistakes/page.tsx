import type { Metadata } from "next";
import Link from "next/link";
import { AnswerKey } from "@/components/exam/answer-key";
import { DrillPanel } from "@/components/practice/drill-panel";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { SUBTESTS, type Subtest } from "@/lib/bank/types";
import { loadTopics } from "@/lib/exam/results";
import { SUBTEST_NAME } from "@/lib/labels";
import { canDrill } from "@/lib/practice/analysis";
import { loadMistakes, ROUND } from "@/lib/practice/mistakes";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bank kesalahan" };

export default async function MistakesPage({ searchParams }: PageProps<"/dashboard/mistakes">) {
  const { user, vip } = await requireMember("/dashboard/mistakes");
  const { bagian, lihat } = await searchParams;
  const [all, topics] = await Promise.all([loadMistakes(user), loadTopics(user)]);
  const subtest = SUBTESTS.find((s) => s === bagian) ?? null;
  const showFixed = lihat === "benar";
  const open = all.filter((m) => !m.fixed);
  const list = all.filter((m) => m.fixed === showFixed && (!subtest || m.subtest === subtest));
  const inSubtest = (s: Subtest | null) => all.filter((m) => m.fixed === showFixed && (!s || m.subtest === s)).length;
  const toRetry = Math.min(ROUND, open.filter((m) => !subtest || m.subtest === subtest).length);
  const href = (s: Subtest | null, fixed: boolean) => `/dashboard/mistakes?${new URLSearchParams({ ...(s && { bagian: s }), ...(fixed && { lihat: "benar" }) })}`;
  const groups = [...Map.groupBy(list, (m) => `${m.subtest}:${m.topic}`).values()].sort((a, b) => b.length - a.length);
  const tab = (active: boolean) => cn("rounded-md border px-3 py-1.5 font-medium", active ? "border-print bg-print text-white" : "hover:bg-ground");

  if (!all.length) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Bank kesalahan</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Setiap soal yang belum tepat di tryout terkumpul di sini, lengkap dengan pembahasannya. Kerjakan satu tryout dulu untuk mengisinya.</p>
        <Button asChild className="mt-6"><Link href="/dashboard/tryout/skd-mini-1">Kerjakan Mini Tryout, 20 menit</Link></Button>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-6xl space-y-12 px-5 py-10 sm:px-8">
      <section>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{open.length ? `${open.length} soal masih perlu diperbaiki` : "Semua kesalahanmu sudah diperbaiki"}</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Berisi soal TWK, TIU, dan SKB yang bernilai 0, serta soal TKP di bawah 4 poin, dari semua tryout yang sudah selesai. Soal keluar dari daftar setelah kamu menjawabnya dengan benar.</p>
        {toRetry > 0 && <Button asChild size="lg" className="mt-6"><Link href={`/dashboard/mistakes/ulangi${subtest ? `?bagian=${subtest}` : ""}`}>Ulangi {toRetry} soal{subtest && ` ${subtest}`}</Link></Button>}
      </section>

      <section>
        <nav aria-label="Saring soal" className="flex flex-wrap gap-2">
          <Link href={href(null, showFixed)} aria-current={!subtest || undefined} className={tab(!subtest)}>Semua ({inSubtest(null)})</Link>
          {SUBTESTS.filter((s) => all.some((m) => m.subtest === s)).map((s) => <Link key={s} href={href(s, showFixed)} aria-current={subtest === s || undefined} className={tab(subtest === s)}>{s} ({inSubtest(s)})</Link>)}
          <Link href={href(subtest, !showFixed)} className="px-3 py-1.5 font-medium underline underline-offset-4 sm:ml-auto">{showFixed ? "Lihat yang masih salah" : `Lihat yang sudah diperbaiki (${all.length - open.length})`}</Link>
        </nav>
        {!list.length && <p className="mt-6 text-lg">{showFixed ? "Belum ada yang diperbaiki di sini. Mulai dengan mengulangi beberapa soal." : "Tidak ada yang tersisa di sini."}</p>}
        <div className="mt-8 space-y-10">
          {groups.map((group) => (
            <section key={`${group[0]!.subtest}${group[0]!.topic}`}>
              <h2 className="flex flex-wrap items-baseline gap-x-2 text-xl font-bold">{group[0]!.topic}<span className="text-base font-normal text-muted">{SUBTEST_NAME[group[0]!.subtest]}, {group.length} soal</span></h2>
              <ul className="mt-3 divide-y border-y">
                {group.map((m) => (
                  <li key={m.id}>
                    <details className="group">
                      <summary className="flex items-baseline gap-4 py-3.5 leading-snug"><span className="line-clamp-2 min-w-0 flex-1 group-open:font-semibold">{m.text}</span><span className="num shrink-0 text-sm text-muted">{m.fixed ? "sudah benar" : m.timesWrong > 1 ? `salah ${m.timesWrong} kali` : m.selected ? `${m.score} poin` : "tidak dijawab"}</span></summary>
                      <div className="max-w-3xl space-y-6 pt-2 pb-8"><AnswerKey question={m} byAi={m.byAi}><p className="mt-3 text-sm text-muted">Dari {m.packageTitle}.{m.tries > 0 && ` Sudah kamu ulangi ${m.tries} kali.`}</p></AnswerKey></div>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </section>

      <DrillPanel vip={vip} topics={topics.filter((t) => canDrill(t.topic) && t.points < t.max).map((t) => ({ subtest: t.subtest, topic: t.topic, share: Math.round((t.points / t.max) * 100) }))} />
    </div>
  );
}
