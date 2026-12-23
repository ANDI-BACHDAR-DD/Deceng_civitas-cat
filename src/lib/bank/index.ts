import { createHash } from "node:crypto";
import { SKB } from "./skb";
import { TIU, TIU_MINI } from "./tiu";
import { TKP, TKP_MINI } from "./tkp";
import { TWK, TWK_MINI } from "./twk";
import type { Draft, Package, Question, Subtest } from "./types";

/** The same name always gives the same id, so writing the bank again updates rows instead of doubling them. */
export function stableId(name: string): string {
  const hex = createHash("sha256").update(`civitas:${name}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const LABELS = ["A", "B", "C", "D", "E"] as const;
/** 4.800, 7,5 and Rp7.480.000 as numbers. Anything else is not one. */
const numeric = (text: string) => (/^(Rp)?\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(text) ? Number(text.replace("Rp", "").replaceAll(".", "").replace(",", ".")) : NaN);

/**
 * Drafts list the right answer first. Here every option gets its place: numbers from small to large, the way printed
 * exams do it, and the rest in an order drawn from the question's own name, so that no letter is right more often.
 */
function build(slug: string, order: number, subtest: Subtest, draft: Draft): Question {
  const key = `${slug}:${order}`;
  const options = draft.options.map((text, i) => ({
    text,
    figure: draft.optionFigures?.[i] ?? null,
    score: subtest === "TKP" ? 5 - i : i === (draft.answerAt ?? 0) ? 5 : 0,
    place: draft.answerAt !== undefined ? i : numeric(text),
    draw: createHash("sha256").update(`${key}:${i}`).digest("hex"),
  }));
  const sorted = options.every((o) => !Number.isNaN(o.place)) ? options.sort((a, b) => a.place - b.place) : options.sort((a, b) => (a.draw < b.draw ? -1 : 1));
  return {
    id: stableId(key), order, subtest, topic: draft.topic, level: draft.level, text: draft.text, figure: draft.figure ?? null, why: draft.why,
    options: sorted.map(({ text, figure, score }, i) => ({ id: stableId(`${key}:${LABELS[i]}`), label: LABELS[i]!, text, figure, score })),
  };
}

export function pack(meta: Omit<Package, "id" | "questions">, parts: Partial<Record<Subtest, Draft[]>>): Package {
  const drafts = (Object.entries(parts) as [Subtest, Draft[]][]).flatMap(([subtest, list]) => list.map((draft) => ({ subtest, draft })));
  return { ...meta, id: stableId(meta.slug), questions: drafts.map(({ subtest, draft }, i) => build(meta.slug, i + 1, subtest, draft)) };
}

/** KepmenPANRB 674/2026, general applicants: 30 TWK, 35 TIU and 45 TKP questions in 100 minutes. */
export const SKD_PASSING = { twk: 65, tiu: 80, tkp: 166 } as const;

/** Every topic there is, by subtest. */
export const topicsOf = (subtest: Subtest) => [...new Set(PACKAGES.flatMap((p) => p.questions).filter((q) => q.subtest === subtest).map((q) => q.topic))];

export const PACKAGES: Package[] = [
  pack({ slug: "skd-lengkap-1", title: "Tryout SKD Lengkap 1", category: "SKD", minutes: 100, isFree: true, isRanked: true, passing: SKD_PASSING,
    description: "110 soal dengan susunan, waktu, dan nilai ambang batas yang sama seperti SKD CPNS 2026." }, { TWK, TIU, TKP }),
  // A fifth of the real exam, so the passing grade is a fifth too, rounded up.
  pack({ slug: "skd-mini-1", title: "Mini Tryout SKD 1", category: "SKD", minutes: 20, isFree: true, isRanked: false, passing: { twk: 13, tiu: 16, tkp: 34 },
    description: "22 soal, seperlima ukuran SKD, untuk berlatih saat waktu terbatas." }, { TWK: TWK_MINI, TIU: TIU_MINI, TKP: TKP_MINI }),
  pack({ slug: "skb-prakom-1", title: "SKB Pranata Komputer 1", category: "SKB", minutes: 20, isFree: false, isRanked: false, passing: null,
    description: "20 soal kompetensi bidang: SDLC, basis data, jaringan, keamanan informasi, SPBE, dan pemrograman." }, { SKB }),
];
