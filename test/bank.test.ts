import { describe, expect, test } from "vitest";
import { PACKAGES } from "@/lib/bank";
import { TIU, TIU_MINI } from "@/lib/bank/tiu";
import type { Draft, Package, Subtest } from "@/lib/bank/types";

const count = (p: Package, subtest: Subtest) => p.questions.filter((q) => q.subtest === subtest).length;
const best = (q: Package["questions"][number]) => q.options.find((o) => o.score === 5)!;
const [full, mini, skb] = PACKAGES as [Package, Package, Package];

describe("the shape of the bank", () => {
  test("the full tryout has the real exam's 30, 35 and 45 questions", () => {
    expect([count(full, "TWK"), count(full, "TIU"), count(full, "TKP"), full.minutes]).toEqual([30, 35, 45, 100]);
    expect(full.passing).toEqual({ twk: 65, tiu: 80, tkp: 166 });
  });

  test("the short tryout is a fifth of it", () => {
    expect([count(mini, "TWK"), count(mini, "TIU"), count(mini, "TKP"), mini.minutes]).toEqual([6, 7, 9, 20]);
  });

  test.each(PACKAGES)("$slug has complete keys, unique ids and no repeated option", (p) => {
    expect(new Set(p.questions.flatMap((q) => [q.id, ...q.options.map((o) => o.id)])).size).toBe(p.questions.length * 6);
    for (const q of p.questions) {
      expect(q.options.map((o) => o.label), q.text).toEqual(["A", "B", "C", "D", "E"]);
      expect(q.options.map((o) => o.score).sort(), q.text).toEqual(q.subtest === "TKP" ? [1, 2, 3, 4, 5] : [0, 0, 0, 0, 5]);
      expect(new Set(q.options.map((o) => o.text)).size, q.text).toBe(5);
      expect(q.options.every((o) => (o.figure !== null) === (q.figure !== null)), q.text).toBe(true);
    }
  });

  test("no question appears twice", () => {
    const texts = PACKAGES.flatMap((p) => p.questions.filter((q) => !q.figure).map((q) => q.text));
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe("the bank cannot be guessed", () => {
  test("no letter is right more than a third of the time", () => {
    for (const p of [full, skb]) for (const label of "ABCDE") {
      expect(p.questions.filter((q) => best(q).label === label).length / p.questions.length, `${p.slug} ${label}`).toBeLessThan(1 / 3);
    }
  });

  test("always choosing the longest option fails the exam", () => {
    for (const subtest of ["TWK", "TKP"] as const) {
      const points = full.questions.filter((q) => q.subtest === subtest).reduce((sum, q) => sum + q.options.reduce((a, b) => (b.text.length > a.text.length ? b : a)).score, 0);
      expect(points, subtest).toBeLessThan(full.passing![subtest === "TWK" ? "twk" : "tkp"]);
    }
  });
});

/** Every key that can be worked out is worked out here, from the question and not from its explanation. */
describe("computed answer keys", () => {
  const drafts = [...TIU, ...TIU_MINI];
  const about = (start: string): Draft => {
    const found = drafts.filter((d) => d.text.startsWith(start));
    expect(found.length, start).toBe(1);
    return found[0]!;
  };
  const key = (d: Draft) => d.options[d.answerAt ?? 0]!;
  const number = (text: string) => Number(text.replace("Rp", "").replaceAll(".", "").replace(",", "."));
  const series = (step: (previous: number[], i: number) => number, first: number[], n: number) => {
    const list = [...first];
    while (list.length < n) list.push(step(list, list.length));
    return list;
  };

  test.each([
    ["37,5% dari 640", 0.375 * 640 + 0.25 * 320],
    ["(2 1/4 + 1 1/2)", (2.25 + 1.5) / 0.75],
    ["48 × 125", 48 * 125 - 24 * 50],
    ["Jika 2 pangkat x", ((x) => x + 2 * (x ** 2 - 3 * x))(Math.log2(32))],
    ["15% dari 480", 0.15 * 480 + (3 / 8) * 160],
    ["Dua belas pegawai", (12 * (15 - 5)) / 10],
    ["Sebuah laptop", 8_000_000 * 0.85 * 1.1],
    ["Keran A", 1 / (1 / 6 + 1 / 4 - 1 / 12)],
    ["Uang Ani", (40_000 / (5 - 3)) * (3 + 5)],
    ["Jika 3 → 10", 9 ** 2 + 1],
  ])("%s", (start, answer) => expect(number(key(about(start)))).toBeCloseTo(answer, 6));

  test("two vehicles meet", () => {
    const hours = (340 - 60) / (60 + 80);
    expect(key(about("Kota X"))).toBe(`${9 + hours}.00`);
  });

  test("number series, against the terms printed in the question", () => {
    const rules: [string, number[]][] = [
      ["3, 7, 15", series((p) => p.at(-1)! * 2 + 1, [3], 6)],
      ["5, 8, 14", series((p, i) => p.at(-1)! + 3 * i, [5], 6)],
      ["2, 9, 4", series((p) => p.at(-2)! * 2, [2, 9], 8)],
      ["1, 2, 6", series((p, i) => p.at(-1)! + i ** 2, [1], 6)],
      ["80, 40, 44", series((p, i) => (i % 2 ? p.at(-1)! / 2 : p.at(-1)! + 4), [80], 7)],
    ];
    for (const [start, terms] of rules) {
      const draft = about(start);
      const printed = draft.text.split(",").map((t) => t.trim()).filter((t) => /^\d+$/.test(t)).map(Number);
      expect(terms.slice(0, printed.length)).toEqual(printed);
      expect(key(draft)).toBe(terms.slice(printed.length).join(" dan "));
    }
  });

  test("quantitative comparison", () => {
    const relation = (pairs: [number, number][]) => {
      const signs = new Set(pairs.map(([p, q]) => Math.sign(p - q)));
      return signs.size > 1 ? "Hubungan P dan Q tidak dapat ditentukan" : { 1: "P lebih besar daripada Q", 0: "P sama dengan Q", "-1": "P lebih kecil daripada Q" }[String([...signs][0])];
    };
    expect(key(about("P = 3/8"))).toBe(relation([[3 / 8, 0.37]]));
    expect(key(about("40% dari x"))).toBe(relation([[24 / 0.4, 0.25 * 240]]));
    expect(key(about("x² = 49"))).toBe(relation([[7, 6], [-7, 6]]));
    expect(key(about("P = rata-rata"))).toBe(relation([[(12 + 15 + 18 + 23) / 4, [25, 12, 19, 15, 20].sort((a, b) => a - b)[2]!]]));
  });

  const permutations = <T,>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations(list.toSpliced(i, 1)).map((rest) => [x, ...rest])));
  /** The one value that holds in every arrangement the rules allow. */
  const only = <T,>(values: T[]) => {
    expect(new Set(values).size).toBe(1);
    return values[0]!;
  };

  test("orders and schedules have exactly one answer", () => {
    const queue = permutations(["Adi", "Budi", "Citra", "Dewi", "Eko"]).filter((o) => {
      const at = (name: string) => o.indexOf(name);
      return at("Citra") === 0 && at("Budi") + 1 === at("Dewi") && at("Eko") > at("Dewi") && at("Adi") !== at("Citra") + 1;
    });
    expect(key(about("Adi, Budi"))).toBe(only(queue.map((o) => o[2]!)));

    const week = permutations(["Anggaran", "Aset", "Hukum", "Kepegawaian", "Pelayanan"]).filter((o) => {
      const at = (name: string) => o.indexOf(name);
      return at("Anggaran") === 2 && at("Hukum") < 2 && at("Aset") === at("Pelayanan") + 1;
    });
    expect(key(about("Lima rapat"))).toBe(only(week.map((o) => o[4]!)));

    const ages = permutations(["Rina", "Sari", "Tono", "Umar", "Vina"]).filter((o) => {
      const older = (a: string, b: string) => o.indexOf(a) < o.indexOf(b);
      return older("Rina", "Sari") && older("Sari", "Tono") && older("Umar", "Vina") && older("Vina", "Rina");
    });
    expect(key(about("Rina lebih tua"))).toBe(only(ages.map((o) => o[2]!)));

    const cars = permutations(["Merah", "Putih", "Hitam", "Biru"]).filter((o) => {
      const at = (name: string) => o.indexOf(name);
      return at("Hitam") === 3 && Math.abs(at("Merah") - at("Biru")) === 2 && at("Putih") === (at("Merah") + at("Biru")) / 2 && at("Merah") !== 0;
    });
    expect(key(about("Empat mobil"))).toBe(only(cars.map((o) => o[0]!)));
  });

  test("exactly one team meets the rules", () => {
    const draft = about("Tiga dari lima");
    const valid = draft.options.filter((team) => {
      const has = (name: string) => team.includes(name);
      return (!has("Andi") || has("Bela")) && !(has("Citra") && has("Dodi")) && has("Eka") === has("Dodi");
    });
    expect(valid).toEqual([key(draft)]);
  });

  test("one truth among four statements", () => {
    const suspects = ["Ani", "Beni", "Citra", "Dedi"].filter((who) => [who !== "Ani", who === "Citra", who === "Dedi", who !== "Dedi"].filter(Boolean).length === 1);
    expect(suspects).toEqual([key(about("Salah satu dari Ani"))]);
  });

  test("a syllogism's answer holds in every possible world, and the other options do not", () => {
    // A world says which kinds of thing exist. With three properties there are eight kinds, so 255 worlds that are not empty.
    type Thing = [boolean, boolean, boolean];
    const kinds: Thing[] = Array.from({ length: 8 }, (_, i) => [!!(i & 1), !!(i & 2), !!(i & 4)]);
    const worlds = Array.from({ length: 256 }, (_, w) => kinds.filter((_, i) => w & (1 << i)));
    const all = (a: number, b: number) => (w: Thing[]) => w.some((x) => x[a]) && w.every((x) => !x[a] || x[b]);
    const none = (a: number, b: number) => (w: Thing[]) => w.every((x) => !(x[a] && x[b]));
    const some = (a: number, b: number) => (w: Thing[]) => w.some((x) => x[a] && x[b]);
    const someNot = (a: number, b: number) => (w: Thing[]) => w.some((x) => x[a] && !x[b]);
    const follows = (premises: ((w: Thing[]) => boolean)[], claim: (w: Thing[]) => boolean) => worlds.filter((w) => premises.every((p) => p(w))).every(claim);

    // 0 digital archive, 1 backed up, 2 in the cupboard
    const archive = [all(0, 1), none(1, 2)];
    expect([none(0, 2), some(0, 2), all(2, 0), all(1, 0), some(2, 1)].map((c) => follows(archive, c))).toEqual([true, false, false, false, false]);
    // 0 passed, 1 certificate, 2 general affairs
    const training = [all(0, 1), someNot(2, 1)];
    expect([someNot(2, 0), none(2, 0), some(2, 0), all(1, 0), none(2, 1)].map((c) => follows(training, c))).toEqual([true, false, false, false, false]);
    // 0 lecturer, 1 researcher, 2 author: nothing certain about lecturers and authors
    const lecturers = [all(0, 1), some(1, 2)];
    expect([some(0, 2), all(2, 1), none(0, 2), all(1, 0)].map((c) => follows(lecturers, c))).toEqual([false, false, false, false]);
  });
});
