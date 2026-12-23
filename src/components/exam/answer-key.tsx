import type { Figure, Shape } from "@/lib/bank/types";
import { cn } from "@/lib/utils";
import { Bubble } from "./bubble";
import { Drawing, QuestionFigure } from "./figure";

type Keyed = { text: string; figure: Figure | null; explanation: string; selected: string | null; options: { id: string; label: string; text: string; figure: Shape[] | null; score: number }[] };

/** A question with what each option is worth, the person's own answer and the explanation. Only for finished exams. */
export const AnswerKey = ({ question, byAi = false, children }: { question: Keyed; byAi?: boolean; children?: React.ReactNode }) => (
  <>
    <p className="text-lg leading-relaxed whitespace-pre-line">{question.text}</p>
    {question.figure && <QuestionFigure figure={question.figure} />}
    <ul className="space-y-1">
      {question.options.map((o) => (
        <li key={o.id} className={cn("flex items-center gap-3 rounded-md px-2 py-2", o.score === 5 && "bg-ok-soft")}>
          <Bubble label={o.label} filled={o.id === question.selected} />
          {o.figure && <Drawing shapes={o.figure} className="size-12 shrink-0" />}
          <span className="min-w-0 flex-1 leading-snug">{o.text}{o.id === question.selected && <span className="ml-2 text-sm font-semibold text-muted">jawabanmu</span>}</span>
          <span className="num shrink-0 text-sm font-semibold">{o.score} poin</span>
        </li>
      ))}
    </ul>
    <div className="border-t pt-5">
      <p className="font-bold">Pembahasan</p>
      <p className="mt-1 leading-relaxed">{question.explanation}</p>
      {byAi && <p className="mt-3 text-sm text-muted">Soal dan pembahasan ini ditulis AI. Kuncinya sudah diperiksa ulang oleh AI, tetapi masih mungkin keliru.</p>}
      {children}
    </div>
  </>
);
