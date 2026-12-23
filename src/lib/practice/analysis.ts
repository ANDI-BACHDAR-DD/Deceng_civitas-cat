import type { Subtest } from "../bank/types";

export type TopicResult = {
  subtest: Subtest; topic: string; questions: number; points: number; max: number;
  /** 0 to 100. */
  share: number;
  /** Average per question. */
  seconds: number;
  empty: number;
};
type Answered = { subtest: Subtest; topic: string; score: number; seconds: number; selected: string | null };

/** One exam by topic, worst first. Topics that lost the same share are sorted by how many points that was. */
export function analyse(questions: readonly Answered[]): TopicResult[] {
  return [...Map.groupBy(questions, (q) => `${q.subtest}:${q.topic}`).values()].map((list) => {
    const [points, max] = [list.reduce((sum, q) => sum + q.score, 0), list.length * 5];
    return {
      subtest: list[0]!.subtest, topic: list[0]!.topic, questions: list.length, points, max, share: Math.round((points / max) * 100),
      seconds: Math.round(list.reduce((sum, q) => sum + q.seconds, 0) / list.length), empty: list.filter((q) => !q.selected).length,
    };
  }).sort((a, b) => a.points / a.max - b.points / b.max || (b.max - b.points) - (a.max - a.points) || a.topic.localeCompare(b.topic));
}

/** Much slower than the exam allows: half as long again as the time there is for each question. */
export const isSlow = (seconds: number, minutes: number, questions: number) => seconds > ((minutes * 60) / questions) * 1.5;

/** The AI writes text, and a figure question needs drawings. */
export const canDrill = (topic: string) => topic !== "Figural";

/** The topic to practise next: the weakest one a set can be written for, unless nothing is lost anywhere. */
export const topicToDrill = <T extends { topic: string; points: number; max: number }>(topics: readonly T[]): T | null => topics.find((t) => canDrill(t.topic) && t.points < t.max) ?? null;
