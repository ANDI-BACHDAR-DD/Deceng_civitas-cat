import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Bubble } from "@/components/exam/bubble";
import { Drawing, QuestionFigure } from "@/components/exam/figure";
import { requireMember } from "@/lib/auth";
import type { Subtest } from "@/lib/bank/types";
import { loadReview, type ReviewedQuestion } from "@/lib/exam/results";
import { SUBTEST_NAME } from "@/lib/labels";
import { cn, formatDate, formatDuration } from "@/lib/utils";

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
  const { user } = await requireMember(`/dashboard/results/${attemptId}`);
  const review = await loadReview(user.id, attemptId);
  if (!review || !review.questions.length) notFound();
  const { attempt, pack, questions } = review;
  // Without a choice, start at the first question that lost points.
  const wanted = questions.find((q) => q.order === Number(soal)) ?? questions.find((q) => q.score < 5) ?? questions[0]!;
  const at = questions.indexOf(wanted);
  const href = (q: ReviewedQuestion) => `/dashboard/results/${attemptId}?soal=${q.order}`;
  const groups = [...Map.groupBy(questions, (q) => q.subtest)] as [Subtest, ReviewedQuestion[]][];
  const marks = (Object.keys(LOOK) as Mark[]).map((m) => ({ m, n: questions.filter((q) => mark(q) === m).length })).filter(({ n }) => n);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <p><Link href="/dashboard" className="font-medium underline underline-offset-4">Kembali ke dasbor</Link></p>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{pack.title}: nilai {attempt.totalScore}</h1>
      <p className="mt-1 text-muted">{formatDate(attempt.submittedAt!)}, selesai dalam {formatDuration((attempt.submittedAt!.getTime() - attempt.startedAt.getTime()) / 1000)}.</p>

      <div className="mt-8 grid items-start gap-10 lg:grid-cols-[1fr_21rem]">
        <article aria-labelledby="question" className="min-w-0 rounded-lg border-2 border-print">
          <header className="flex flex-wrap items-baseline gap-x-3 rounded-t-[5px] border-b-2 border-print bg-print-soft px-4 py-3 sm:px-6">
            <h2 id="question" className="text-lg font-bold">Soal {wanted.order}</h2>
            <p>{wanted.subtest}, {wanted.topic}, {LEVEL[wanted.difficulty]}</p>
            <p className="num ml-auto font-semibold">{wanted.score} dari 5 poin</p>
          </header>
          <div className="space-y-6 p-4 sm:p-6">
            <p className="text-lg leading-relaxed whitespace-pre-line">{wanted.text}</p>
            {wanted.figure && <QuestionFigure figure={wanted.figure} />}
            <ul className="space-y-1">
              {wanted.options.map((o) => (
                <li key={o.id} className={cn("flex items-center gap-3 rounded-md px-2 py-2", o.score === 5 && "bg-ok-soft")}>
                  <Bubble label={o.label} filled={o.id === wanted.selected} />
                  {o.figure && <Drawing shapes={o.figure} className="size-12 shrink-0" />}
                  <span className="min-w-0 flex-1 leading-snug">{o.text}{o.id === wanted.selected && <span className="ml-2 text-sm font-semibold text-muted">jawabanmu</span>}</span>
                  <span className="num shrink-0 text-sm font-semibold">{o.score} poin</span>
                </li>
              ))}
            </ul>
            <div className="border-t pt-5">
              <h3 className="font-bold">Pembahasan</h3>
              <p className="mt-1 leading-relaxed">{wanted.explanation}</p>
              <p className="mt-3 text-sm text-muted">{wanted.selected ? `Kamu menjawab dalam ${formatDuration(wanted.seconds)}.` : "Kamu tidak menjawab soal ini."}</p>
            </div>
            <nav aria-label="Soal lain" className="flex justify-between gap-4 font-medium">
              {at > 0 ? <Link href={href(questions[at - 1]!)} scroll={false} className="underline underline-offset-4">Soal {questions[at - 1]!.order}</Link> : <span />}
              {at < questions.length - 1 && <Link href={href(questions[at + 1]!)} scroll={false} className="underline underline-offset-4">Soal {questions[at + 1]!.order}</Link>}
            </nav>
          </div>
        </article>

        <aside className="space-y-6 lg:sticky lg:top-6">
          {groups.map(([subtest, list]) => (
            <section key={subtest}>
              <h2 className="flex items-baseline gap-2 font-semibold">{SUBTEST_NAME[subtest]}<span className="num ml-auto">{list.reduce((sum, q) => sum + q.score, 0)}</span></h2>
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
