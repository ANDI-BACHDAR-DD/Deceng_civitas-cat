"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Bubble } from "@/components/exam/bubble";
import { Drawing, QuestionFigure } from "@/components/exam/figure";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";
import { AnswerQueue, type Answer, type Connection } from "@/lib/exam/answer-queue";
import type { Room } from "@/lib/exam/engine";
import { SUBTEST_NAME } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { Clock } from "./clock";
import { QuestionList } from "./question-list";
import { setTheme, useTheme, type Theme } from "./theme";

const EMPTY: Answer = { optionId: null, flagged: false, seconds: 0 };
const THEMES: [Theme, string, string][] = [["classic", "Tampilan klasik", "Klasik"], ["focus", "Mode fokus", "Fokus"]];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ExamRoom({ room }: { room: Room }) {
  const { attemptId, questions } = room;
  const router = useRouter();
  const theme = useTheme();
  const [connection, setConnection] = useState<Connection>("saved");
  const [deadline, setDeadline] = useState(() => performance.now() + room.remainingMs);
  const [ending, setEnding] = useState<"by-hand" | "time-up" | null>(null);
  const [failed, setFailed] = useState(false);
  const [index, setIndex] = useState(0);
  /** In the classic view a choice counts only after pressing save, as in the real CAT. */
  const [draft, setDraft] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const seenSince = useRef<number | null>(null);
  const tabs = useRef(room.tabSwitches);
  const over = useRef(false);

  const [queue] = useState(() => {
    const key = `civitas:exam:${attemptId}`;
    return new AnswerQueue({
      // keepalive lets a request finish when the page is being closed.
      post: async (action, body) => {
        const response = await fetch(`/api/exams/${attemptId}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(15_000) });
        const reply = (await response.json().catch(() => ({}))) as { remainingMs?: number };
        return { status: response.status, ...(typeof reply.remainingMs === "number" && { remainingMs: reply.remainingMs }) };
      },
      storage: {
        read: () => localStorage.getItem(key),
        write: (value) => {
          try {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
          } catch { /* Storage is off or full. The answers are still in memory. */ }
        },
      },
      onConnection: (now) => {
        setConnection(now);
        if (now === "saved") setFailed(false);
      },
      onTime: (ms) => setDeadline(performance.now() + ms),
      onClosed: () => void end("time-up"),
    });
  });
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => ({
    ...Object.fromEntries(room.answers.map(({ questionId, ...answer }) => [questionId, answer])),
    ...Object.fromEntries(queue.restore(new Set(questions.map((q) => q.id)))),
  }));

  const question = questions[index]!;
  const answer = answers[question.id] ?? EMPTY;
  const classic = theme === "classic";
  const chosen = classic ? (draft ?? answer.optionId) : answer.optionId;
  const unsaved = classic && draft !== null && draft !== answer.optionId;
  const empty = questions.filter((q) => !answers[q.id]?.optionId).length;
  const flagged = questions.filter((q) => answers[q.id]?.flagged).length;

  /** Seconds this question has been looked at since the last time we asked. */
  function lap() {
    const since = seenSince.current;
    if (since === null) return 0;
    seenSince.current = performance.now();
    return (seenSince.current - since) / 1000;
  }

  function change(patch: Partial<Answer>) {
    const next = { ...answer, ...patch, seconds: answer.seconds + lap() };
    setAnswers((all) => ({ ...all, [question.id]: next }));
    queue.set(question.id, next);
  }

  /** Leaving a question stores the time spent on it, and what is decided on the way out. */
  function open(target: number, patch: Partial<Answer> = {}) {
    if (target < 0 || target >= questions.length || target === index) return;
    change(patch);
    setDraft(null);
    setIndex(target);
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }

  function choose(optionId: string) {
    if (classic) setDraft(optionId);
    else if (optionId !== answer.optionId) change({ optionId });
  }

  function saveAndNext() {
    const patch = draft ? { optionId: draft } : {};
    if (index < questions.length - 1) return open(index + 1, patch);
    change(patch);
    setDraft(null);
  }

  async function end(how: "by-hand" | "time-up") {
    // The clock, the server and the button can all end the exam, but only one of them does.
    if (over.current) return;
    over.current = true;
    setEnding(how);
    setFailed(false);
    if (how === "by-hand") {
      change({});
      if (!(await queue.submit())) {
        over.current = false;
        // There is time left, so back to the questions. Everything is still here.
        setEnding(null);
        setFailed(true);
        return;
      }
    } else {
      while (!(await queue.submit())) {
        setFailed(true);
        await pause(3000);
      }
    }
    router.replace(`/dashboard/results/${attemptId}`);
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || ending || document.querySelector("[role=alertdialog]")) return;
    const letter = event.key.toUpperCase();
    const option = question.options.find((o) => o.label === letter);
    if (option) choose(option.id);
    else if (letter === "R") change({ flagged: !answer.flagged });
    else if (event.key === "ArrowRight") open(index + 1);
    else if (event.key === "ArrowLeft") open(index - 1);
    else return;
    event.preventDefault();
  });
  const onHide = useEffectEvent((leaving: boolean) => {
    if (ending) return;
    change({});
    seenSince.current = null;
    // Reloading the page hides it too, but is not leaving the exam for another tab.
    if (!leaving) queue.countTabSwitch(++tabs.current);
    void queue.flush();
  });

  useEffect(() => {
    queue.start();
    seenSince.current = performance.now();
    let leaving = false;
    const visibility = () => {
      if (document.visibilityState === "hidden") return onHide(leaving);
      seenSince.current = performance.now();
      // Computers sleep, and their clocks with them. Ask how much time is really left.
      void queue.flush();
    };
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener("keydown", onKey, { signal });
    window.addEventListener("online", () => void queue.flush(), { signal });
    window.addEventListener("pagehide", () => { leaving = true; }, { signal });
    window.addEventListener("pageshow", () => { leaving = false; }, { signal });
    document.addEventListener("visibilitychange", visibility, { signal });
    return () => {
      stop.abort();
      queue.stop();
    };
  }, [queue]);

  if (ending) {
    return (
      <main className="grid min-h-dvh place-items-center px-5 text-center">
        <div role="status" className="max-w-md">
          <h1 className="text-3xl font-bold tracking-tight">{ending === "time-up" ? "Waktu habis" : "Mengumpulkan jawaban"}</h1>
          <p className="mt-3 text-lg text-muted">{failed ? "Server belum bisa dihubungi. Jangan tutup halaman ini, kami terus mencoba." : "Jawabanmu sedang dinilai."}</p>
        </div>
      </main>
    );
  }

  const list = <QuestionList questions={questions} answers={answers} current={index} theme={theme} onOpen={open} />;
  const flag = <Button variant="outline" aria-pressed={answer.flagged} onClick={() => change({ flagged: !answer.flagged })} className={cn(answer.flagged && "border-[#8a6a00] bg-part hover:bg-part")}>{answer.flagged ? "Hapus tanda ragu-ragu" : "Tandai ragu-ragu"}</Button>;
  return (
    <div className={cn("min-h-dvh", classic && "bg-ground")}>
      <header className={cn("sticky top-0 z-10 border-b bg-paper", classic && "border-b-2 border-print")}>
        <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto] items-center gap-x-5 gap-y-2 px-4 py-2.5 sm:px-6 md:grid-cols-[1fr_auto_auto_auto]">
          <div className="min-w-0">
            <p className="truncate leading-tight font-bold">{room.title}</p>
            <p className="text-sm leading-tight text-muted">Latihan, bukan ujian BKN</p>
          </div>
          <Clock deadline={deadline} onZero={() => void end("time-up")} className="md:order-2" />
          <div role="group" aria-label="Tampilan" className="flex w-fit rounded-md border p-0.5">
            {THEMES.map(([value, name, short]) => <button key={value} type="button" aria-pressed={theme === value} aria-label={name} onClick={() => { setDraft(null); setTheme(value); }} className={cn("rounded px-2.5 py-1 text-sm font-medium", theme === value ? "bg-print text-white" : "hover:bg-ground")}><span className="max-md:hidden">{name}</span><span className="md:hidden">{short}</span></button>)}
          </div>
          <span className="justify-self-end md:order-3"><Finish empty={empty} flagged={flagged} unsaved={unsaved} onConfirm={() => void end("by-hand")} /></span>
        </div>
        <Status connection={connection} failed={failed} attemptId={attemptId} />
      </header>

      <main className={cn("mx-auto grid gap-6 px-4 py-6 sm:px-6", classic ? "max-w-7xl lg:grid-cols-[1fr_20rem]" : "max-w-3xl")}>
        <article aria-labelledby="question" className={cn("min-w-0", classic && "self-start rounded-md border bg-paper")}>
          <header className={cn("flex flex-wrap items-baseline gap-x-3", classic ? "border-b bg-print-soft px-4 py-3 sm:px-6" : "mb-6")}>
            <h1 id="question" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">Soal {question.order} dari {questions.length}</h1>
            <p className="text-muted">{SUBTEST_NAME[question.subtest]}</p>
          </header>
          <div className={cn("space-y-6", classic && "p-4 sm:p-6")}>
            <p className={cn("leading-relaxed whitespace-pre-line", classic ? "text-lg" : "text-xl")}>{question.text}</p>
            {question.figure && <QuestionFigure figure={question.figure} />}
            <div role="group" aria-label="Pilihan jawaban" className="space-y-1.5">
              {question.options.map((o) => (
                <button key={o.id} type="button" aria-pressed={o.id === chosen} onClick={() => choose(o.id)}
                  className={cn("flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-lg leading-snug hover:bg-ground", o.id === chosen && "bg-print-soft hover:bg-print-soft")}>
                  <Bubble label={o.label} filled={o.id === chosen} />
                  {o.figure && <Drawing shapes={o.figure} className="size-14 shrink-0" />}
                  <span className="min-w-0 flex-1">{o.text}</span>
                </button>
              ))}
            </div>
            {classic ? (
              <div className="flex flex-wrap items-center gap-3 border-t pt-5">
                <Button onClick={saveAndNext} disabled={!chosen}>Simpan dan lanjutkan</Button>
                <Button variant="outline" onClick={() => open(index + 1)} disabled={index === questions.length - 1}>Lewatkan soal ini</Button>
                {flag}
                {unsaved && <p className="w-full text-sm font-medium text-danger">Pilihanmu belum disimpan. Tekan Simpan dan lanjutkan.</p>}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 border-t pt-5">
                <Button variant="outline" onClick={() => open(index - 1)} disabled={index === 0}>Sebelumnya</Button>
                <Button onClick={() => open(index + 1)} disabled={index === questions.length - 1}>Berikutnya</Button>
                {flag}
                <p className="w-full text-sm text-muted max-md:hidden">Lewat papan ketik: A sampai E untuk menjawab, panah kiri dan kanan untuk pindah soal, R untuk ragu-ragu.</p>
              </div>
            )}
          </div>
        </article>

        {classic && <aside className="self-start rounded-md border bg-paper p-4 max-lg:hidden">{list}</aside>}
        <details className={cn("rounded-md border bg-paper", classic && "lg:hidden")}>
          <summary className="px-4 py-3 font-semibold">Daftar soal, {empty} belum dijawab</summary>
          <div className="border-t p-4">{list}</div>
        </details>
      </main>
    </div>
  );
}

function Finish({ empty, flagged, unsaved, onConfirm }: { empty: number; flagged: number; unsaved: boolean; onConfirm: () => void }) {
  const open = [empty && `${empty} soal belum dijawab`, flagged && `${flagged} soal masih kamu tandai ragu-ragu`].filter(Boolean).join(", dan ");
  const description = [open ? `${open}.` : "Semua soal sudah dijawab.", unsaved && "Pilihan di soal ini juga belum disimpan.", "Setelah selesai, jawabanmu tidak bisa diubah lagi."].filter(Boolean).join(" ");
  return <Confirm trigger={<Button variant="outline" size="sm" className="md:h-11 md:px-5 md:text-base">Selesai ujian</Button>} title="Selesaikan ujian sekarang?" description={description} action="Selesaikan ujian" onConfirm={onConfirm} />;
}

/** Silent while everything works. */
function Status({ connection, failed, attemptId }: { connection: Connection; failed: boolean; attemptId: string }) {
  const signedOut = connection === "signed-out";
  const trouble = signedOut || connection === "offline";
  return (
    <div role="status">
      {trouble && (
        <p className="bg-part px-4 py-2 text-center font-medium">
          {signedOut ? <>Sesimu berakhir. <a href={`/login?next=/exam/${attemptId}`} className="underline underline-offset-4">Masuk lagi</a> untuk melanjutkan. Jawabanmu masih tersimpan di sini.</>
            : failed ? "Ujian belum bisa dikumpulkan karena server tidak bisa dihubungi. Jawabanmu masih ada di sini. Coba lagi sebentar lagi."
            : "Koneksi terputus. Lanjutkan saja, jawabanmu disimpan di perangkat ini dan dikirim setelah tersambung lagi."}
        </p>
      )}
    </div>
  );
}
