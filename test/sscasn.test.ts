import { eq, sql } from "drizzle-orm";
import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { DEMO_FORMATION, FORMATIONS } from "@/lib/bank/formations";
import { ensureBank } from "@/lib/bank/load";
import { asServer, asUser } from "@/lib/db/client";
import { sscasnSimulations } from "@/lib/db/schema";
import { chancesFor } from "@/lib/exam/chances";
import { searchFormations } from "@/lib/exam/formation-search";
import { standingOf } from "@/lib/exam/leaderboard";
import { DOCUMENTS, refuse, SAMPLE_FILES, sniff } from "@/lib/sscasn/documents";
import { judge, plainName, sameAgency, SELF_CHECKS, type SelfChecks } from "@/lib/sscasn/judge";
import { judgePlacement, SIGNATURE, STAMP } from "@/lib/sscasn/placement";
import type { Readings } from "@/lib/sscasn/reading";
import { readSample, SAMPLE_BIODATA, SAMPLE_SIZES, sampleSize } from "@/lib/sscasn/samples";
import { changeSimulation, forgetEverything, loadSimulations, removeDocument, startSimulation, storeDocument } from "@/lib/sscasn/store";
import { verify } from "@/lib/sscasn/verify";
import { DENIED, failsWith, signUp } from "./support/fixtures";

/** Supabase Storage, as far as the app uses it. The rules on who reaches which file are tested in security.test.ts. */
const files = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("@/lib/supabase/server", () => ({
  supabaseForUser: async () => ({ storage: { from: () => ({
    list: async (folder: string) => ({ data: [...files.keys()].filter((k) => k.startsWith(`${folder}/`)).map((k) => ({ name: k.slice(folder.length + 1) })), error: null }),
    upload: async (path: string, bytes: Uint8Array) => { files.set(path, bytes); return { error: null }; },
    remove: async (paths: string[]) => { paths.forEach((p) => files.delete(p)); return { error: null }; },
    download: async (path: string) => (files.has(path) ? { data: new Blob([files.get(path) as BlobPart]), error: null } : { data: null, error: { message: "not found" } }),
  }) } }),
}));

const GOOD: Readings = {
  ktp: { isIdentityCard: true, legible: true, complete: true, name: "ANDI PRATAMA" },
  transcript: { isTranscript: true, legible: true, complete: true, name: "Andi Pratama", level: "S1", major: "Teknologi Informasi" },
  letter: { isApplicationLetter: true, legible: true, complete: true, name: "Andi Pratama", addressee: "Menteri Pendidikan Tinggi, Sains, dan Teknologi Republik Indonesia", position: "Pranata Komputer Ahli Pertama", hasStatement: true, signed: true, stamp: "ELECTRONIC", signatureOnStamp: "NONE" },
};
const formation = { agencyName: DEMO_FORMATION.agency, positionTitle: DEMO_FORMATION.position, educationLevels: [...DEMO_FORMATION.levels] as ("S1" | "D4")[], requiredMajors: [...DEMO_FORMATION.majors] };
const document = (name: string) => ({ name, size: 100_000, type: "application/pdf" });
const documents = { ktp: document("ktp.jpg"), transcript: document("t.pdf"), letter: document("l.pdf") };
const RIGHT = { type: "electronic", x: SIGNATURE.x - STAMP.electronic.width - 6, y: SIGNATURE.y - 6 } as const;
const decide = (change: Partial<Parameters<typeof judge>[0]> = {}) => judge({ formation, biodata: SAMPLE_BIODATA, documents, placement: RIGHT, readings: GOOD, ...change });
const failed = (r: ReturnType<typeof judge>) => r.findings.filter((f) => f.status === "fail").map((f) => f.id);
const file = (kb: number, start: number[]) => { const b = new Uint8Array(kb * 1024); b.set(start); return b; };
const [PDF, JPG, PNG] = [[0x25, 0x50, 0x44, 0x46, 0x2d], [0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47]];

describe("what the upload button takes", () => {
  test.each([
    ["ktp", file(150, JPG!), null], ["ktp", file(150, PDF!), "harus berupa JPG"], ["ktp", file(201, JPG!), "batasnya 200 KB"], ["ktp", file(20, JPG!), "minimalnya 80 KB"], ["ktp", file(150, PNG!), "harus berupa JPG"],
    ["letter", file(1000, PDF!), null], ["letter", file(1001, PDF!), "batasnya 1000 KB"], ["transcript", file(300, [0x50, 0x4b, 3, 4]), "harus berupa PDF"],
  ] as const)("%s", (kind, bytes, reason) => (reason ? expect(refuse(kind, bytes)).toContain(reason) : expect(refuse(kind, bytes)).toBeNull()));

  test("every example would be accepted, and its size on the page is the real one", async () => {
    for (const name of SAMPLE_FILES) {
      const kind = name.startsWith("ktp") ? "ktp" : name.startsWith("transkrip") ? "transcript" : "letter";
      const bytes = await readSample(name);
      expect(refuse(kind, bytes), name).toBeNull();
      expect(sniff(bytes)).toBe(DOCUMENTS[kind].types[0]);
      expect(SAMPLE_SIZES[name]).toBe(await sampleSize(name));
    }
  });
});

describe("where the stamp goes", () => {
  const at = (type: "electronic" | "paper", x: number, y: number) => judgePlacement({ type, x, y }).ok;
  test("an electronic one beside the signature, on the left, touching nothing", () => {
    expect(judgePlacement(RIGHT).ok).toBe(true);
    expect(at("electronic", SIGNATURE.x - 10, SIGNATURE.y - 6)).toBe(false);
    expect(at("electronic", SIGNATURE.x + SIGNATURE.width + 2, SIGNATURE.y)).toBe(false);
    expect(at("electronic", 24, 252)).toBe(false);
    expect(at("electronic", 60, 100)).toBe(false);
    expect(at("electronic", 195, 262)).toBe(false);
  });
  test("a paper one under a part of the signature", () => {
    expect(at("paper", SIGNATURE.x - 8, SIGNATURE.y - 5)).toBe(true);
    expect(at("paper", RIGHT.x, RIGHT.y)).toBe(false);
  });
  test("no position is right for both kinds", () => {
    for (let x = 0; x <= 182; x += 2) for (let y = 0; y <= 265; y += 2) expect(at("electronic", x, y) && at("paper", x, y), `${x},${y}`).toBe(false);
  });
});

describe("the verdict", () => {
  test("everything right is MS", () => expect(decide()).toMatchObject({ verdict: "MS" }));

  test.each([
    ["formation-fit", { biodata: { ...SAMPLE_BIODATA, majorName: "Teknologi Pangan" }, readings: { ...GOOD, transcript: { ...GOOD.transcript, major: "Teknologi Pangan" } } }],
    ["ktp-name", { readings: { ...GOOD, ktp: { ...GOOD.ktp, name: "ANDI PRATOMO" } } }],
    ["ktp-readable", { readings: { ...GOOD, ktp: { ...GOOD.ktp, legible: false } } }],
    ["transcript-degree", { readings: { ...GOOD, transcript: { ...GOOD.transcript, level: "D3" as const } } }],
    ["transcript-readable", { readings: { ...GOOD, transcript: { ...GOOD.transcript, isTranscript: false } } }],
    ["letter-agency", { readings: { ...GOOD, letter: { ...GOOD.letter, addressee: "Kepala Badan Pusat Statistik" } } }],
    ["letter-statement", { readings: { ...GOOD, letter: { ...GOOD.letter, hasStatement: false } } }],
    ["letter-signed", { readings: { ...GOOD, letter: { ...GOOD.letter, signed: false } } }],
    ["letter-stamp", { readings: { ...GOOD, letter: { ...GOOD.letter, signatureOnStamp: "PARTLY" as const } } }],
    ["letter-stamp", { readings: { ...GOOD, letter: { ...GOOD.letter, stamp: "NONE" as const } } }],
    ["letter-stamp", { readings: { ...GOOD, letter: { ...GOOD.letter, stamp: "PAPER" as const, signatureOnStamp: "NONE" as const } } }],
    ["letter-file", { documents: { ktp: documents.ktp, transcript: documents.transcript } }],
  ])("%s alone is enough for TMS, and says how to fix it", (id, change) => {
    const result = decide(change);
    expect(result.verdict).toBe("TMS");
    expect(failed(result)).toEqual([id]);
    expect(result.findings.find((f) => f.id === id)!.fix).toBeTruthy();
  });

  test("a paper stamp with the signature partly on it is right", () => {
    expect(decide({ readings: { ...GOOD, letter: { ...GOOD.letter, stamp: "PAPER", signatureOnStamp: "PARTLY" } } }).verdict).toBe("MS");
  });

  test("the practice stamp gives advice and never decides", () => {
    for (const placement of [null, { type: "electronic", x: 0, y: 0 } as const]) {
      expect(decide({ placement })).toMatchObject({ verdict: "MS" });
      expect(decide({ placement }).findings.find((f) => f.id === "placement")!.status).toBe("tip");
    }
  });

  test("a person's own check counts the same, and what nobody looked at leaves it open", () => {
    const all = Object.fromEntries(Object.keys(SELF_CHECKS).map((k) => [k, true])) as SelfChecks;
    expect(decide({ readings: {}, self: all }).verdict).toBe("MS");
    expect(decide({ readings: {}, self: { ...all, "letter-signed": false } }).verdict).toBe("TMS");
    expect(decide({ readings: {}, self: {} }).verdict).toBeNull();
    expect(decide({ readings: {}, self: { ...all, "ktp-name": false } }).findings.find((f) => f.id === "ktp-name")!.detail).toBe("Belum terpenuhi: nama di biodata sama persis dengan nama di KTP.");
  });

  test("names are compared as people, not as strings", () => {
    expect(plainName("ANDI  Pratama, S.Kom.")).toBe(plainName("Andi Pratama"));
    expect(plainName("Nur'aini")).not.toBe(plainName("Nuraida"));
  });

  test("a minister is the head of their ministry, and every formation recognises its own agency only", () => {
    expect(sameAgency("Menteri Keuangan Republik Indonesia", "Kementerian Keuangan")).toBe(true);
    expect(sameAgency("Bupati Sleman", "Pemerintah Kabupaten Sleman")).toBe(true);
    expect(sameAgency("Kepala Badan Kepegawaian Negara", "Badan Kepegawaian Negara")).toBe(true);
    const agencies = [...new Set(FORMATIONS.map((f) => f.agency as string))];
    for (const a of agencies) for (const b of agencies) expect(sameAgency(a, b), `${a} / ${b}`).toBe(a === b);
  });
});

describe("a simulation from start to finish", () => {
  let user: { id: string; isDemo: boolean };
  let demo: { id: string; isDemo: boolean };
  const answers = (list: unknown[]) => { const queue = [...list]; return new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: "text", text: JSON.stringify(queue.shift()) }], finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] }) }); };
  /** Answers by what was asked, because the three documents are read at the same time. */
  const reader = (readings: Readings = GOOD) => new MockLanguageModelV4({ doGenerate: async (options) => {
    const asked = JSON.stringify(options.prompt);
    const kind = asked.includes("identity card (KTP)") ? "ktp" : asked.includes("academic transcript.") ? "transcript" : "letter";
    return { content: [{ type: "text", text: JSON.stringify(readings[kind]) }], finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] };
  } });
  const current = async (id: string) => (await loadSimulations(id)).current!.simulation;

  beforeAll(async () => { await ensureBank(); });
  beforeEach(async () => {
    files.clear();
    await asServer((tx) => tx.execute(sql`delete from civitas_private.sample_readings`));
    vi.stubEnv("GEMINI_API_KEY", "");
    user = { id: await signUp(), isDemo: false };
    demo = { id: await signUp({ demo: true }), isDemo: true };
  });
  /** env() remembers what it read, so each setting needs fresh modules. */
  async function withAi(paid: boolean) {
    vi.resetModules();
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("GEMINI_PAID", paid ? "true" : "");
    return (await import("@/lib/sscasn/verify")).verify;
  }

  test("the examples: read by the AI once, then remembered for everyone", async () => {
    const check = await withAi(false);
    const model = reader();
    const id = await startSimulation(demo, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    expect(await check(demo.id, { simulationId: id, ip: "1", mode: "ai", consent: false }, () => [model])).toMatchObject({ verdict: "MS" });
    expect(model.doGenerateCalls).toHaveLength(3);
    const other = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    await check(user.id, { simulationId: other, ip: "1", mode: "ai", consent: false }, () => [model]);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(await current(demo.id)).toMatchObject({ verdict: "MS", checkedBy: "AI" });
  });

  test("a real applicant's documents are never sent with a free key, whatever the request says", async () => {
    const check = await withAi(false);
    const model = reader();
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    await storeDocument(user, id, "letter", new File([file(200, PDF!) as BlobPart], "surat saya.pdf"));
    await expect(check(user.id, { simulationId: id, ip: "1", mode: "ai", consent: true }, () => [model])).rejects.toMatchObject({ code: "PERSONAL_DOCUMENTS" });
    expect(model.doGenerateCalls).toHaveLength(0);
    const checks = Object.fromEntries(Object.keys(SELF_CHECKS).map((k) => [k, true]));
    expect(await check(user.id, { simulationId: id, ip: "1", mode: "self", checks })).toMatchObject({ verdict: "MS" });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  test("with a paid key they are sent only after consent, and what was read is not kept", async () => {
    const check = await withAi(true);
    const model = reader();
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA });
    for (const [kind, start] of [["ktp", JPG], ["transcript", PDF], ["letter", PDF]] as const) await storeDocument(user, id, kind, new File([file(150, start!) as BlobPart], `${kind}.x`));
    await expect(check(user.id, { simulationId: id, ip: "1", mode: "ai", consent: false }, () => [model])).rejects.toMatchObject({ code: "NO_CONSENT" });
    expect(model.doGenerateCalls).toHaveLength(0);
    expect(await check(user.id, { simulationId: id, ip: "1", mode: "ai", consent: true }, () => [model])).toMatchObject({ verdict: "MS" });
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(await asServer((tx) => tx.execute(sql`select 1 from civitas_private.sample_readings`))).toHaveLength(0);
  });

  test("without a key the AI says so, and checking by hand still works", async () => {
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "flawed" });
    await expect(verify(user.id, { simulationId: id, ip: "1", mode: "ai", consent: true })).rejects.toMatchObject({ code: "AI_DISABLED" });
    expect((await verify(user.id, { simulationId: id, ip: "1", mode: "self", checks: {} })).verdict).toBeNull();
  });

  test("an answer that does not fit the schema is refused, and nothing is stored", async () => {
    const check = await withAi(false);
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    await expect(check(user.id, { simulationId: id, ip: "1", mode: "ai", consent: false }, () => [answers([{}, {}, {}])])).rejects.toMatchObject({ code: "AI_BAD_OUTPUT" });
    expect((await current(user.id)).checkedAt).toBeNull();
  });

  test("changing anything afterwards takes the verdict away, saving the same again does not", async () => {
    const checks = Object.fromEntries(Object.keys(SELF_CHECKS).map((k) => [k, true]));
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    const again = () => verify(user.id, { simulationId: id, ip: "1", mode: "self", checks });
    await again();
    await changeSimulation(user.id, id, { biodata: SAMPLE_BIODATA });
    expect((await current(user.id)).verdict).toBe("MS");
    for (const change of [() => changeSimulation(user.id, id, { biodata: { ...SAMPLE_BIODATA, fullName: "Budi" } }), () => changeSimulation(user.id, id, { formationId: FORMATIONS[1].id }), () => changeSimulation(user.id, id, { placement: RIGHT }), () => removeDocument(user.id, id, "letter")]) {
      await again();
      await change();
      expect(await current(user.id)).toMatchObject({ verdict: null, checkedAt: null, auditNotes: [] });
    }
  });

  test("a verdict on documents that changed while they were read is not stored", async () => {
    const check = await withAi(false);
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" });
    const slow = reader();
    const original = slow.doGenerate;
    slow.doGenerate = async (options) => { await changeSimulation(user.id, id, { biodata: { ...SAMPLE_BIODATA, fullName: "Budi" } }); return original(options); };
    await expect(check(user.id, { simulationId: id, ip: "1", mode: "ai", consent: false }, () => [slow])).rejects.toMatchObject({ code: "CHANGED" });
    expect((await current(user.id)).verdict).toBeNull();
  });

  test("replacing, removing and starting over leave no file behind", async () => {
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    const put = (kind: "ktp" | "letter") => storeDocument(user, id, kind, new File([file(100, kind === "ktp" ? JPG! : PDF!) as BlobPart], "x"));
    await put("ktp"); await put("letter"); await put("letter");
    expect(files.size).toBe(2);
    await removeDocument(user.id, id, "ktp");
    expect(files.size).toBe(1);
    await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    expect(files.size).toBe(0);
    await forgetEverything(user);
    expect((await loadSimulations(user.id)).current).toBeNull();
  });

  test("the demo account and wrong files are turned away before anything is stored", async () => {
    const id = await startSimulation(demo, { formationId: DEMO_FORMATION.id, biodata: {}, samples: "good" });
    await expect(storeDocument(demo, id, "ktp", new File([file(100, JPG!) as BlobPart], "ktp.jpg"))).rejects.toMatchObject({ code: "DEMO" });
    const own = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    await expect(storeDocument(user, own, "ktp", new File([file(100, PDF!) as BlobPart], "ktp.jpg"))).rejects.toMatchObject({ code: "REFUSED" });
    await expect(storeDocument(user, id, "ktp", new File([file(100, JPG!) as BlobPart], "ktp.jpg"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(files.size).toBe(0);
  });

  test("finished simulations stay as history, unfinished ones do not", async () => {
    const checks = Object.fromEntries(Object.keys(SELF_CHECKS).map((k) => [k, true]));
    for (let i = 0; i < 12; i += 1) await verify(user.id, { simulationId: await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: SAMPLE_BIODATA, samples: "good" }), ip: "1", mode: "self", checks });
    await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    const { current: now, earlier } = await loadSimulations(user.id);
    expect(now!.simulation.verdict).toBeNull();
    expect(earlier).toHaveLength(9);
  });

  test("a member cannot write a verdict or documents, nor touch another person's simulation", async () => {
    const id = await startSimulation(user, { formationId: DEMO_FORMATION.id, biodata: {} });
    const stranger = await signUp();
    expect(await failsWith(asUser(user.id, (tx) => tx.execute(sql`update civitas.sscasn_simulations set verdict = 'MS'`)))).toBe(DENIED);
    expect(await failsWith(asUser(user.id, (tx) => tx.execute(sql`update civitas.sscasn_simulations set documents = '{}'`)))).toBe(DENIED);
    await expect(changeSimulation(stranger, id, { biodata: SAMPLE_BIODATA })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(verify(stranger, { simulationId: id, ip: "1", mode: "self", checks: {} })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await asUser(stranger, (tx) => tx.delete(sscasnSimulations).where(eq(sscasnSimulations.id, id)).returning({ id: sscasnSimulations.id }))).toHaveLength(0);
    expect(await failsWith(asUser(user.id, (tx) => tx.execute(sql`select * from civitas_private.sample_readings`)))).toBe(DENIED);
  });
});

describe("chances at every formation", () => {
  test("agree with the leaderboard, formation by formation", async () => {
    await ensureBank();
    const score = { total: 396, tkp: 191, tiu: 105 };
    const chances = await chancesFor(score, new Map(FORMATIONS.map((f) => [f.id, f.quota])));
    for (const f of FORMATIONS) {
      const { formation: one } = await standingOf(score, { id: f.id, quota: f.quota });
      expect(chances.get(f.id), f.agency).toMatchObject({ rank: one!.rank, slots: one!.slots, lastTotal: one!.lastTotal, inside: one!.rank <= one!.slots });
    }
  });

  test("the search hides formations that do not take the degree, and sorts by the chance", async () => {
    const list = FORMATIONS.map((f) => ({ id: f.id, agencyName: f.agency, positionTitle: f.position, placementRegion: f.region, educationLevels: [...f.levels] as ("S1" | "D4")[], requiredMajors: [...f.majors], quotaCount: f.quota, historicalApplicants: f.applicants, passingGradeTwk: 65, passingGradeTiu: 80, passingGradeTkp: 166 }));
    const chances = await chancesFor({ total: 396, tkp: 191, tiu: 105 }, new Map(FORMATIONS.map((f) => [f.id, f.quota])));
    const base = { query: "", region: "", onlyFitting: true, sort: "chance", level: "S1", major: "Teknologi Informasi", chances } as const;
    const fitting = searchFormations(list, base);
    expect(fitting.every((f) => f.requiredMajors.includes("Teknologi Informasi"))).toBe(true);
    expect(fitting.length).toBeLessThan(list.length);
    const inside = fitting.map((f) => f.chance!.inside);
    expect(inside).toEqual([...inside].sort((a, b) => Number(b) - Number(a)));
    expect(searchFormations(list, { ...base, query: "keuangan prakom" })).toHaveLength(0);
    expect(searchFormations(list, { ...base, query: "pranata sleman" }).map((f) => f.agencyName)).toEqual(["Pemerintah Kabupaten Sleman"]);
    expect(searchFormations(list, { ...base, onlyFitting: false, sort: "ratio", chances: null })[0]!.agencyName).toBe("Pemerintah Provinsi Nusa Tenggara Timur");
  });
});
