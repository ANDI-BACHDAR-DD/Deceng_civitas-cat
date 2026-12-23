import { DEMO_FORMATION } from "../bank/formations";
import { PACKAGES, stableId } from "../bank/index";
import type { Question } from "../bank/types";
import { createRandom } from "../random";

export const DEMO_EMAIL = "demo@civitascat.id";
export const DEMO_PROFILE = { fullName: "Andi Pratama", educationLevel: "S1", majorName: "Teknologi Informasi", targetProvince: "DKI Jakarta", targetFormationId: DEMO_FORMATION.id } as const;

/**
 * Three exams that tell a story: a short warm-up, a full tryout that fails on TIU, and a second one that passes but
 * would still miss the SKB places. For TWK and TIU the plan says how many answers per topic are right, for TKP the
 * average points per question.
 */
type Run = { name: string; slug: string; daysAgo: number; minutes: number; tabs: number; right: Record<string, number>; tkp: Record<string, number>; empty: number };
const RUNS: Run[] = [
  { name: "warm-up", slug: "skd-mini-1", daysAgo: 16, minutes: 17, tabs: 1, empty: 0,
    right: { Nasionalisme: 1, Integritas: 1, "Bela Negara": 0, "Pilar Negara": 1, "Bahasa Indonesia": 1, Silogisme: 1, "Penalaran Induktif": 1, Analitis: 0, Berhitung: 1, "Deret Angka": 0, "Soal Cerita": 0, Figural: 0 },
    tkp: { "Pelayanan Publik": 4, "Jejaring Kerja": 4, "Sosial Budaya": 4, "Teknologi Informasi": 4, Profesionalisme: 3.5, "Anti Radikalisme": 4 } },
  { name: "first", slug: "skd-lengkap-1", daysAgo: 9, minutes: 100, tabs: 2, empty: 4,
    right: { Nasionalisme: 3, Integritas: 4, "Bela Negara": 2, "Pilar Negara": 2, "Bahasa Indonesia": 4, Silogisme: 3, "Penalaran Induktif": 3, Analitis: 2, Berhitung: 3, "Deret Angka": 1, "Perbandingan Kuantitatif": 1, "Soal Cerita": 1, Figural: 0 },
    tkp: { "Pelayanan Publik": 4, "Jejaring Kerja": 3.6, "Sosial Budaya": 3.7, "Teknologi Informasi": 4.1, Profesionalisme: 3.6, "Anti Radikalisme": 3.9 } },
  { name: "second", slug: "skd-lengkap-1", daysAgo: 2, minutes: 96, tabs: 0, empty: 1,
    right: { Nasionalisme: 4, Integritas: 5, "Bela Negara": 3, "Pilar Negara": 3, "Bahasa Indonesia": 5, Silogisme: 4, "Penalaran Induktif": 4, Analitis: 3, Berhitung: 3, "Deret Angka": 3, "Perbandingan Kuantitatif": 1, "Soal Cerita": 2, Figural: 1 },
    tkp: { "Pelayanan Publik": 4.4, "Jejaring Kerja": 4, "Sosial Budaya": 4.2, "Teknologi Informasi": 4.5, Profesionalisme: 4, "Anti Radikalisme": 4.2 } },
];

export type DemoAnswer = { question: Question; option: string | null; points: number; flagged: boolean; seconds: number };
export type DemoRun = { name: string; packageId: string; ranked: boolean; daysAgo: number; minutes: number; tabs: number; answers: DemoAnswer[] };

const PACE = { TWK: 34, TIU: 78, TKP: 42, SKB: 50 };
const HARDER = { EASY: 0, MEDIUM: 1, HOTS: 2 };

function sit(run: Run): DemoRun {
  const pack = PACKAGES.find((p) => p.slug === run.slug)!;
  const random = createRandom(stableId(run.name).charCodeAt(0) * 1000 + run.minutes);
  const chosen = new Map<string, Question["options"][number]>();
  for (const [topic, questions] of Map.groupBy(pack.questions, (q) => `${q.subtest}:${q.topic}`)) {
    const name = topic.split(":")[1]!;
    if (questions[0]!.subtest === "TKP") {
      // Rounding each answer up or down keeps the topic on its average.
      let owed = 0;
      for (const q of questions) {
        owed += run.tkp[name] ?? 4;
        const points = Math.min(5, Math.max(1, Math.round(owed + random.between(-0.8, 0.8))));
        owed -= points;
        chosen.set(q.id, q.options.find((o) => o.score === points)!);
      }
    } else {
      // The easier questions are the ones answered right.
      const byEase = questions.map((q) => ({ q, ease: HARDER[q.level] + random.next() })).sort((a, b) => a.ease - b.ease);
      byEase.forEach(({ q }, i) => {
        const wrong = q.options.filter((o) => o.score === 0);
        chosen.set(q.id, i < (run.right[name] ?? 0) ? q.options.find((o) => o.score === 5)! : wrong[random.integer(0, wrong.length - 1)]!);
      });
    }
  }
  // Time ran out on some of the hard ones that would have been wrong anyway.
  const blank = new Set(pack.questions.filter((q) => q.subtest === "TIU" && chosen.get(q.id)!.score === 0).slice(-run.empty || pack.questions.length).map((q) => q.id));
  const pace = pack.questions.map((q) => PACE[q.subtest] * (1 + HARDER[q.level] * 0.25) * random.between(0.6, 1.4));
  const scale = (run.minutes * 60) / pace.reduce((a, b) => a + b, 0);
  return {
    name: run.name, packageId: pack.id, ranked: pack.isRanked, daysAgo: run.daysAgo, minutes: run.minutes, tabs: run.tabs,
    answers: pack.questions.map((question, i) => {
      const option = blank.has(question.id) ? null : chosen.get(question.id)!;
      return { question, option: option?.id ?? null, points: option?.score ?? 0, flagged: !option || (question.level === "HOTS" && random.chance(0.35)), seconds: Math.max(4, Math.floor(pace[i]! * scale)) };
    }),
  };
}

export const demoRuns = (): DemoRun[] => RUNS.map(sit);
