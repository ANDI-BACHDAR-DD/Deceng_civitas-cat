"use client";

import { useState } from "react";
import { Bubble } from "@/components/exam/bubble";
import { Drawing, QuestionFigure } from "@/components/exam/figure";
import { Button } from "@/components/ui/button";
import { SAMPLES } from "@/lib/bank/samples";
import { SUBTEST_NAME } from "@/lib/labels";
import { cn } from "@/lib/utils";

/** Three questions to try before signing up. Each one shows a different scoring rule. */
export function SampleExam() {
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const sample = SAMPLES[at]!;
  const pick = chosen[at];
  const answered = pick !== undefined;
  return (
    <section aria-label="Coba tiga soal" className="rounded-lg border-2 border-print bg-paper">
      <div className="flex items-center gap-3 rounded-t-md border-b-2 border-print bg-print-soft px-4 py-3 sm:px-5">
        <p className="mr-auto font-semibold">{SUBTEST_NAME[sample.subtest]}</p>
        <div className="flex gap-1.5">
          {SAMPLES.map((_, i) => (
            <button key={i} type="button" onClick={() => setAt(i)} aria-label={`Soal ${i + 1}${chosen[i] === undefined ? "" : ", sudah dijawab"}`} aria-current={i === at || undefined}
              className={cn("size-8 rounded border-2 border-print font-bold", chosen[i] === undefined ? "bg-paper text-print" : "bg-print text-white", i === at && "outline-2 outline-offset-2 outline-print")}>{i + 1}</button>
          ))}
        </div>
      </div>
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-lg leading-snug">{sample.text}</p>
        {sample.figure && <QuestionFigure figure={sample.figure} />}
        <div className={cn(sample.figure ? "grid grid-cols-3 gap-2 sm:grid-cols-5" : "space-y-1")}>
          {sample.options.map((option, i) => {
            const label = "ABCDE"[i]!;
            return (
              <button key={i} type="button" onClick={() => setChosen({ ...chosen, [at]: i })} aria-pressed={pick === i}
                className={cn("flex w-full gap-3 rounded-md p-2 text-left hover:bg-ground", sample.figure && "flex-col items-center", answered && option.score === 5 && "bg-ok-soft hover:bg-ok-soft")}>
                {option.figure ? <><Drawing shapes={option.figure} className="size-12" /><span className="sr-only">{option.text}</span></> : null}
                <Bubble label={label} filled={pick === i} className={sample.figure ? "order-first" : ""} />
                {!option.figure && <span className="min-w-0 flex-1 self-center leading-snug">{option.text}</span>}
                {answered && <span className="num shrink-0 self-center text-sm font-semibold text-muted">{option.score} poin</span>}
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="min-h-18">
          {answered
            ? <p className="leading-snug"><strong>{sample.options[pick]!.score === 5 ? "Tepat, 5 poin." : `Kamu mendapat ${sample.options[pick]!.score} poin.`}</strong> {sample.why}</p>
            : <p className="text-muted">Pilih satu jawaban untuk melihat nilainya.</p>}
          {answered && at < SAMPLES.length - 1 && <Button variant="outline" size="sm" className="mt-3" onClick={() => setAt(at + 1)}>Soal berikutnya</Button>}
        </div>
      </div>
    </section>
  );
}
