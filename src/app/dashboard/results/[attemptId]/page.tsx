import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AnswerKey } from "@/components/exam/answer-key";
import { ScoreBars, scoreRows } from "@/components/exam/score-bars";
import { FormationStanding } from "@/components/exam/standing";
import { DiagnosisPanel } from "@/components/practice/diagnosis";
import { DrillPanel } from "@/components/practice/drill-panel";
import { TopicAnalysis } from "@/components/practice/topic-analysis";
import { Button } from "@/components/ui/button";
import { aiConfigured } from "@/lib/ai";
import { requireMember } from "@/lib/auth";
import type { Subtest } from "@/lib/bank/types";
import { loadReview, type ReviewedQuestion } from "@/lib/exam/results";
import { verdict } from "@/lib/exam/verdict";
import { SUBTEST_NAME } from "@/lib/labels";
import { analyse, canDrill, topicToDrill } from "@/lib/practice/analysis";
import { savedDiagnosis } from "@/lib/practice/diagnose";
import { cn, formatDate, formatDuration, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Pembahasan" };

type Mark = "full" | "part" | "none" | "empty";
const mark = (q: ReviewedQuestion): Mark => (!q.selected ? "empty" : q.score === 5 ? "full" : q.subtest === "TKP" ? "part" : "none");
const LOOK: Record<Mark, { style: string; name: string }> = {
  full: { style: "border-ok bg-ok text-white", name: "Nilai penuh" },
  part: { style: "border-[#8a6a00] bg-part text-ink", name: "TKP, kurang dari 5 poin" },
  none: { style: "border-danger bg-danger-soft text-danger", name: "Salah" },
  empty: { style: "border-dashed border-[#7a919d] bg-paper text-muted", name: "Tidak dijawab" },
};
const LEVEL = { EASY: "mudah", MEDIUM: "sedang", HOTS: "HOTS" };

export default async function ResultPage({ params, searchParams }: PageProps<"/dashboard/results/[attemptId]">) {
  const { attemptId } = await params;
  const { soal } = await searchParams;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  const { user, vip } = await requireMember(`/dashboard/results/${attemptId}`);
  const review = await loadReview(user, attemptId);
  if (!review) notFound();
  const { attempt, pack, questions, standing, formation, total } = review;
  const { title, text } = pack.isRanked ? verdict({ total, isPassedPg: attempt.isPassedPg }, standing, formation !== null)
    : attempt.isPassedPg === null ? { title: `Nilaimu ${total} dari ${pack.totalQuestions * 5}`, text: "Paket ini tidak punya ambang batas dan tidak masuk peringkat." }
    : { title: attempt.isPassedPg ? `Nilaimu ${total}, lolos ambang batas paket ini` : `Nilaimu ${total}, belum lolos ambang batas paket ini`, text: "Paket pendek ini untuk latihan, jadi tidak masuk peringkat." };
  const counts = (subtest: Subtest) => questions.filter((q) => q.subtest === subtest).length;
  const limits = pack.passingGradeTwk === null ? null : { twk: pack.passingGradeTwk, tiu: pack.passingGradeTiu!, tkp: pack.passingGradeTkp! };
  const took = (attempt.submittedAt!.getTime() - attempt.startedAt.getTime()) / 1000;
  const summary = (
    <>
      <p><Link href="/dashboard" className="font-medium underline underline-offset-4">Kembali ke dasbor</Link></p>
      <h1 className="mt-4 max-w-3xl text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">{text}</p>
      <p className="mt-3 max-w-2xl">{pack.title}, {formatDate(attempt.submittedAt!)}. {attempt.status === "EXPIRED" || took >= pack.durationMinutes * 60 - 1 ? `Waktu ${pack.durationMinutes} menitmu habis.` : `Selesai dalam ${formatDuration(took)}.`} {attempt.tabSwitchCount > 0 && `Kamu meninggalkan halaman ujian ${attempt.tabSwitchCount} kali.`}</p>
      {standing?.formation && formation && <FormationStanding place={standing.formation} />}
      {standing && <p className="mt-5">Di antara semua formasi, nilai ini di peringkat <strong>{formatNumber(standing.national.rank)}</strong> dari {formatNumber(standing.national.participants)} peserta, termasuk peserta simulasi.</p>}
    </>
  );
  // The key stays closed while the same package is being taken again.
  if (!questions.length) {
    return (
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        {summary}
        <section className="mt-10 rounded-lg border-2 border-print bg-print-soft px-5 py-4"><h2 className="text-lg font-bold">Pembahasannya ditutup sementara</h2><p className="mt-1">Kamu sedang mengerjakan paket yang sama. Pembahasan terbuka lagi setelah ujian itu selesai.</p></section>
        <Button asChild className="mt-6"><Link href="/dashboard">Buka ujian yang berjalan dari dasbor</Link></Button>
      </div>
    );
  }
  const topics = analyse(questions);
  const drillable = topics.filter((t) => canDrill(t.topic) && t.points < t.max);
  // A set about one topic has nothing to compare.
  const varied = topics.length > 1;
  const diagnosis = varied ? await savedDiagnosis(user, review) : null;
  // Without a choice, start at the first question that lost points.
  const wanted = questions.find((q) => q.order === Number(soal)) ?? questions.find((q) => q.score < 5) ?? questions[0]!;
  const at = questions.indexOf(wanted);
  const href = (q: ReviewedQuestion) => `/dashboard/results/${attemptId}?soal=${q.order}`;
  const groups = [...Map.groupBy(questions, (q) => q.subtest)] as [Subtest, ReviewedQuestion[]][];
  const marks = (Object.keys(LOOK) as Mark[]).map((m) => ({ m, n: questions.filter((q) => mark(q) === m).length })).filter(({ n }) => n);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      {summary}
      {counts("SKB") === 0 && (
        <section className="mt-10 max-w-2xl">
          <h2 className="mb-4 text-2xl font-bold tracking-tight">Nilai per subtes</h2>
          <ScoreBars rows={scoreRows({ twk: attempt.scoreTwk, tiu: attempt.scoreTiu, tkp: attempt.scoreTkp }, { twk: counts("TWK"), tiu: counts("TIU"), tkp: counts("TKP") }, limits)} />
        </section>
      )}

      {varied && (
        <div className="mt-14 space-y-14">
          <TopicAnalysis topics={topics} earlier={review.earlier} minutes={pack.durationMinutes} questions={questions.length} />
          {(diagnosis || (aiConfigured() && total > 0)) && <DiagnosisPanel attemptId={attemptId} saved={diagnosis} />}
        </div>
      )}
      {topicToDrill(topics) && <div className="mt-14"><DrillPanel key={attemptId} vip={vip} topics={drillable} /></div>}

      <h2 id="pembahasan" className="mt-14 scroll-mt-6 text-2xl font-bold tracking-tight">Pembahasan</h2>
      <div className="mt-5 grid items-start gap-10 lg:grid-cols-[1fr_21rem]">
        <article aria-labelledby="question" className="min-w-0 rounded-lg border-2 border-print">
          <header className="flex flex-wrap items-baseline gap-x-3 rounded-t-[5px] border-b-2 border-print bg-print-soft px-4 py-3 sm:px-6">
            <h3 id="question" className="text-lg font-bold">Soal {wanted.order}</h3>
            <p>{wanted.subtest}, {wanted.topic}, {LEVEL[wanted.difficulty]}</p>
            <p className="num ml-auto font-semibold">{wanted.score} dari 5 poin</p>
          </header>
          <div className="space-y-6 p-4 sm:p-6">
            <AnswerKey question={wanted} byAi={pack.category === "REMEDIAL"}><p className="mt-3 text-sm text-muted">{wanted.selected ? `Kamu menjawab dalam ${formatDuration(wanted.seconds)}.` : "Kamu tidak menjawab soal ini."}</p></AnswerKey>
            <nav aria-label="Soal lain" className="flex justify-between gap-4 font-medium">
              {at > 0 ? <Link href={href(questions[at - 1]!)} scroll={false} className="underline underline-offset-4">Soal {questions[at - 1]!.order}</Link> : <span />}
              {at < questions.length - 1 && <Link href={href(questions[at + 1]!)} scroll={false} className="underline underline-offset-4">Soal {questions[at + 1]!.order}</Link>}
            </nav>
          </div>
        </article>

        <aside className="space-y-6 lg:sticky lg:top-6">
          {groups.map(([subtest, list]) => (
            <section key={subtest}>
              <h3 className="flex items-baseline gap-2 font-semibold">{SUBTEST_NAME[subtest]}<span className="num ml-auto">{list.reduce((sum, q) => sum + q.score, 0)}</span></h3>
              <ol className="mt-2 grid grid-cols-10 gap-1">
                {list.map((q) => (
                  <li key={q.id}>
                    <Link href={href(q)} scroll={false} prefetch={false} aria-current={q === wanted || undefined} aria-label={`Soal ${q.order}: ${LOOK[mark(q)].name}, ${q.score} poin`}
                      className={cn("num grid aspect-square place-items-center rounded-sm border text-xs font-bold", LOOK[mark(q)].style, q === wanted && "outline-3 outline-offset-1 outline-ink")}>{q.order}</Link>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
            {marks.map(({ m, n }) => <li key={m} className="flex items-center gap-2"><span className={cn("size-4 rounded-sm border", LOOK[m].style)} />{LOOK[m].name}: {n}</li>)}
          </ul>
        </aside>
      </div>
    </div>
  );
}
