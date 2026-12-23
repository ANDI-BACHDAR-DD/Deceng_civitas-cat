"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Bubble } from "@/components/exam/bubble";
import { Drawing, QuestionFigure } from "@/components/exam/figure";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { SUBTEST_NAME } from "@/lib/labels";
import { post } from "@/lib/post";
import type { RetryQuestion, RetryResult } from "@/lib/practice/mistakes";
import { cn } from "@/lib/utils";

/** One question at a time, with the key right after the answer. No clock: this is for understanding, not for speed. */
export function RetryRound({ questions, again }: { questions: RetryQuestion[]; again: string }) {
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [result, setResult] = useState<RetryResult | null>(null);
  const [fixed, setFixed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const question = questions[index];

  async function answer(optionId: string) {
    if (busy || result || !question) return;
    setPicked(optionId);
    setBusy(true);
    setError(undefined);
    const { data, error } = await post<RetryResult>(`/api/mistakes/${question.id}`, { optionId });
    if (data) {
      setResult(data);
      if (data.fixed) setFixed((n) => n + 1);
    } else {
      setPicked(null);
      setError(error);
    }
    setBusy(false);
  }

  function next() {
    setIndex(index + 1);
    setPicked(null);
    setResult(null);
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || !question) return;
    const option = question.options.find((o) => o.label === event.key.toUpperCase());
    if (option) void answer(option.id);
    else if (event.key === "ArrowRight" && result) next();
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const stop = new AbortController();
    window.addEventListener("keydown", onKey, { signal: stop.signal });
    return () => stop.abort();
  }, []);

  if (!question) {
    return (
      <div>
        <h1 ref={heading} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none sm:text-4xl">{fixed} dari {questions.length} soal sudah kamu perbaiki</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">{fixed === questions.length ? "Semuanya benar. Soal-soal ini keluar dari daftar yang masih salah." : "Yang masih salah tetap ada di daftar. Baca pembahasannya, lalu coba lagi besok."}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          {/* A plain link, so the next round is read from the server again. */}
          <Button asChild><a href={again}>Ulangi soal berikutnya</a></Button>
          <Button asChild variant="outline"><Link href="/dashboard/mistakes">Kembali ke bank kesalahan</Link></Button>
        </div>
      </div>
    );
  }
  return (
    <article aria-labelledby="question">
      <header className="mb-6 flex flex-wrap items-baseline gap-x-3">
        <h1 id="question" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">Soal {index + 1} dari {questions.length}</h1>
        <p className="text-muted">{SUBTEST_NAME[question.subtest]}, {question.topic}</p>
      </header>
      <div className="space-y-6">
        <p className="text-xl leading-relaxed whitespace-pre-line">{question.text}</p>
        {question.figure && <QuestionFigure figure={question.figure} />}
        <div role="group" aria-label="Pilihan jawaban" className="space-y-1.5">
          {question.options.map((o) => {
            const points = result?.points[o.id];
            return (
              <button key={o.id} type="button" aria-pressed={o.id === picked} disabled={busy || !!result} onClick={() => void answer(o.id)}
                className={cn("flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-lg leading-snug enabled:hover:bg-ground", o.id === picked && "bg-print-soft", points === 5 && "bg-ok-soft", o.id === picked && points !== undefined && points < 4 && "bg-danger-soft")}>
                <Bubble label={o.label} filled={o.id === picked} />
                {o.figure && <Drawing shapes={o.figure} className="size-14 shrink-0" />}
                <span className="min-w-0 flex-1">{o.text}</span>
                {points !== undefined && <span className="num shrink-0 text-sm font-semibold">{points} poin</span>}
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="min-h-32 border-t pt-5">
          {busy && <p className="flex items-center gap-2 text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden />Memeriksa</p>}
          {result && (
            <>
              <p className={cn("text-lg font-bold", result.fixed ? "text-ok" : "text-danger")}>{result.fixed ? (result.score === 5 ? "Benar, 5 poin." : `Sudah baik, ${result.score} poin.`) : result.score ? `Baru ${result.score} poin. Ada sikap yang lebih baik.` : "Belum tepat."}</p>
              <p className="mt-1 leading-relaxed">{result.explanation}</p>
              <Button className="mt-5" onClick={next}>{index === questions.length - 1 ? "Lihat hasil" : "Soal berikutnya"}</Button>
            </>
          )}
          <FormMessage>{error}</FormMessage>
          {!busy && !result && !error && <p className="text-muted">Pilih satu jawaban. Pembahasannya langsung muncul.</p>}
        </div>
      </div>
    </article>
  );
}
