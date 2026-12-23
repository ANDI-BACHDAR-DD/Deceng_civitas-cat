export const SUBTESTS = ["TWK", "TIU", "TKP", "SKB"] as const;
export type Subtest = (typeof SUBTESTS)[number];
export type Difficulty = "EASY" | "MEDIUM" | "HOTS";
export type Category = "SKD" | "SKB" | "REMEDIAL";

/** One shape in a 100 by 100 cell. Everything is optional except what it is. */
export type Shape = {
  t: "triangle" | "square" | "pentagon" | "hexagon" | "circle" | "arrow" | "line";
  /** Centre, 50 and 50 by default. */
  x?: number;
  y?: number;
  /** Width, 60 by default. */
  s?: number;
  /** Clockwise turn in degrees. */
  r?: number;
  solid?: boolean;
};
/** A figure question. `null` marks the cell to find. */
export type Figure = { layout: "row" | "analogy" | "matrix"; cells: (Shape[] | null)[] };

/** How a question is written down in the bank files. */
export type Draft = {
  topic: string;
  level: Difficulty;
  text: string;
  /** The right answer first. For TKP, from five points down to one. */
  options: readonly [string, string, string, string, string];
  why: string;
  figure?: Figure;
  optionFigures?: readonly Shape[][];
  /** Set when the options have a fixed order, as in quantitative comparison: the position of the right answer. */
  answerAt?: number;
};

export type Option = { id: string; label: string; text: string; figure: Shape[] | null; score: number };
export type Question = { id: string; order: number; subtest: Subtest; topic: string; level: Difficulty; text: string; figure: Figure | null; why: string; options: Option[] };
export type Package = {
  id: string; slug: string; title: string; description: string; category: Category; minutes: number;
  isFree: boolean; isRanked: boolean; passing: { twk: number; tiu: number; tkp: number } | null; questions: Question[];
  /** Only for a practice set written by the AI: the one topic it is about. */
  drill?: { subtest: Subtest; topic: string };
};
