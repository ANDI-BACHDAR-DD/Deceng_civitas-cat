import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { LanguageModel } from "ai";
import { asServer, idOf, type Actor } from "../db/client";
import { profiles, sscasnSimulations } from "../db/schema";
import { env } from "../env";
import { AppError } from "../errors";
import { rateLimit } from "../rate-limit";
import { KINDS, type DocumentKind, type Documents, type StoredDocument } from "./documents";
import { judge, type Finding, type SelfChecks, type Verdict } from "./judge";
import { geminiModels } from "../ai";
import { READING_VERSION, readDocument } from "./read";
import { READINGS, type Readings } from "./reading";
import { readSample } from "./samples";
import { biodataSchema } from "./schemas";
import { downloadDocument, loadSimulation } from "./store";

export type AiAccess = "samples" | "all" | "off";
/** What the AI may read here: nothing without a key, only the examples with a free one, everything with a paid one. */
export function aiAccess(): AiAccess {
  const { GEMINI_API_KEY, GEMINI_PAID } = env();
  return !GEMINI_API_KEY ? "off" : GEMINI_PAID === "true" ? "all" : "samples";
}
export const onlySamples = (documents: Documents) => KINDS.every((kind) => !documents[kind] || documents[kind].sample);
export const aiMayRead = (documents: Documents) => {
  const access = aiAccess();
  return access === "all" || (access === "samples" && onlySamples(documents));
};

async function read<K extends DocumentKind>(kind: K, document: StoredDocument, models: () => LanguageModel[], limit: () => Promise<void>): Promise<Readings[K]> {
  if (!document.sample) {
    if (!document.path) throw new AppError(404, "NO_FILE", "Berkasnya sudah tidak ada. Unggah lagi.");
    const bytes = await downloadDocument(document.path);
    await limit();
    return readDocument(models(), kind, bytes);
  }
  const bytes = await readSample(document.sample);
  const key = `${READING_VERSION}:${kind}:${createHash("sha256").update(bytes).digest("hex")}`;
  const [known] = await asServer((tx) => tx.execute<{ reading: unknown }>(sql`select reading from civitas_private.sample_readings where key = ${key}`));
  const parsed = known && READINGS[kind].safeParse(known.reading);
  if (parsed?.success) return parsed.data as Readings[K];
  await limit();
  const reading = await readDocument(models(), kind, bytes);
  await asServer((tx) => tx.execute(sql`insert into civitas_private.sample_readings (key, reading) values (${key}, ${JSON.stringify(reading)}::jsonb) on conflict (key) do update set reading = excluded.reading`));
  return reading;
}

type Request = { simulationId: string; ip: string } & ({ mode: "ai"; consent: boolean } | { mode: "self"; checks: SelfChecks });

export async function verify(user: Actor, request: Request, models: () => LanguageModel[] = geminiModels): Promise<{ verdict: Verdict; findings: Finding[] }> {
  const { simulation, formation, version } = await loadSimulation(user, request.simulationId);
  const biodata = biodataSchema.safeParse(simulation.biodata);
  if (!biodata.success) throw new AppError(422, "NO_BIODATA", "Lengkapi biodatamu dulu.");
  const { documents, placement } = simulation;

  const readings: Partial<Readings> = {};
  if (request.mode === "ai") {
    if (!aiMayRead(documents)) {
      throw aiAccess() === "off" ? new AppError(503, "AI_DISABLED", "Pemeriksaan AI belum diaktifkan di situs ini. Kamu tetap bisa memeriksa sendiri.")
        : new AppError(403, "PERSONAL_DOCUMENTS", "AI di situs ini hanya membaca berkas contoh. Dokumen pribadimu tidak dikirim ke mana pun, jadi periksa sendiri dengan daftar yang tersedia.");
    }
    if (!onlySamples(documents) && !request.consent) throw new AppError(422, "NO_CONSENT", "Setujui dulu pengiriman dokumenmu ke Google Gemini.");
    // Counted once per check, and only when something is really sent.
    let counted: Promise<void> | undefined;
    const limit = () => (counted ??= (async () => {
      await rateLimit("ai-check", `${idOf(user)}:${request.ip}`, 10, 3600);
      await rateLimit("ai-check", "everyone", 200, 86_400);
    })());
    await Promise.all(KINDS.map(async (kind) => {
      const document = documents[kind];
      if (document) Object.assign(readings, { [kind]: await read(kind, document, models, limit) });
    }));
  }

  const result = judge({ formation, biodata: biodata.data, documents, placement, readings, ...(request.mode === "self" && { self: request.checks }) });
  const saved = await asServer((tx) => tx.update(sscasnSimulations)
    .set({ verdict: result.verdict, auditNotes: result.findings, checkedBy: request.mode === "ai" ? "AI" : "SELF", checkedAt: new Date() })
    // Reading takes seconds. If something was changed in the meantime, this verdict is about documents that are gone.
    .where(and(eq(sscasnSimulations.id, simulation.id), eq(sscasnSimulations.userId, idOf(user)), sql`${sscasnSimulations.updatedAt}::text = ${version}`)).returning({ id: sscasnSimulations.id }));
  if (!saved.length) throw new AppError(409, "CHANGED", "Datanya berubah saat sedang diperiksa. Periksa sekali lagi.");
  // From here on, the free simulation is used. Checking the same one again after a correction stays free.
  if (!onlySamples(documents)) await asServer((tx) => tx.update(profiles).set({ freeCheckUsedAt: sql`coalesce(${profiles.freeCheckUsedAt}, now())` }).where(eq(profiles.id, idOf(user))));
  return result;
}
