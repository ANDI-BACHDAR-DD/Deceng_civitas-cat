import type { Subtest } from "@/lib/bank/types";
import type { Answer } from "@/lib/exam/answer-queue";
import type { RoomQuestion } from "@/lib/exam/engine";
import { SUBTEST_NAME } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { Theme } from "./theme";

type State = "answered" | "flagged" | "empty";
export const stateOf = (answer: Answer | undefined): State => (answer?.flagged ? "flagged" : answer?.optionId ? "answered" : "empty");
const NAME: Record<State, string> = { answered: "sudah dijawab", flagged: "ragu-ragu", empty: "belum dijawab" };
/** The classic view has the traffic light colours of a CAT. The other one looks like the sheet itself. */
const LOOK: Record<Theme, Record<State, string>> = {
  classic: { answered: "rounded-sm bg-ok text-white", flagged: "rounded-sm bg-part text-ink", empty: "rounded-sm bg-danger text-white" },
  focus: { answered: "rounded-full bg-pencil text-white", flagged: "rounded-full bg-part text-ink", empty: "rounded-full border-2 border-print text-print" },
};

export function QuestionList({ questions, answers, current, theme, onOpen }: { questions: RoomQuestion[]; answers: Record<string, Answer>; current: number; theme: Theme; onOpen: (index: number) => void }) {
  const groups = [...Map.groupBy(questions.map((q, index) => ({ q, index })), ({ q }) => q.subtest)] as [Subtest, { q: RoomQuestion; index: number }[]][];
  const count = (state: State) => questions.filter((q) => stateOf(answers[q.id]) === state).length;
  return (
    <div className="space-y-5">
      {groups.map(([subtest, list]) => (
        <section key={subtest}>
          <h2 className="text-sm font-semibold">{SUBTEST_NAME[subtest]}</h2>
          <ol className={cn("mt-2 grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-1.5", theme === "classic" && "lg:grid-cols-8 lg:gap-1")}>
            {list.map(({ q, index }) => {
              const state = stateOf(answers[q.id]);
              return (
                <li key={q.id}>
                  <button type="button" onClick={() => onOpen(index)} aria-current={index === current || undefined} aria-label={`Soal ${q.order}, ${NAME[state]}`}
                    className={cn("num grid aspect-square w-full place-items-center text-sm font-bold", theme === "classic" && "lg:text-xs", LOOK[theme][state], index === current && "outline-3 outline-offset-1 outline-ink")}>{q.order}</button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {(["answered", "flagged", "empty"] as const).map((state) => <li key={state} className="flex items-center gap-2"><span className={cn("size-4", LOOK[theme][state])} />{count(state)} {NAME[state]}</li>)}
      </ul>
    </div>
  );
}
