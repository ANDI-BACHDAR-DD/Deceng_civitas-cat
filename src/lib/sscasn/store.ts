import "server-only";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { asServer, asUser, idOf, type Actor } from "../db/client";
import { formations, profiles, sscasnSimulations } from "../db/schema";
import { AppError } from "../errors";
import { log } from "../log";
import { supabaseForUser } from "../supabase/server";
import { KINDS, refuse, SAMPLE_SETS, sniff, type DocumentKind, type Documents, type SampleSet } from "./documents";
import type { Biodata, Placement } from "./schemas";
import { SAMPLE_SIZES } from "./samples";

const BUCKET = "sscasn-docs";
const HISTORY = 10;
export type Simulation = typeof sscasnSimulations.$inferSelect;
/** The person, and for the demo which of its visitors. */
type Owner = { id: string; isDemo: boolean; session?: string | null };
const gone = () => new AppError(404, "NOT_FOUND", "Simulasi ini sudah tidak ada. Muat ulang halamannya.");

/** The newest simulation is the one being worked on. Older ones are results to look back at. */
export const loadSimulations = (user: Actor) =>
  asUser(user, async (tx) => {
    const list = await tx.select({ simulation: sscasnSimulations, formation: formations }).from(sscasnSimulations).innerJoin(formations, eq(formations.id, sscasnSimulations.formationId)).orderBy(desc(sscasnSimulations.createdAt));
    return { current: list[0] ?? null, earlier: list.slice(1).filter((r) => r.simulation.verdict) };
  });

export const loadSimulation = (user: Actor, id: string) =>
  asUser(user, async (tx) => {
    const [found] = await tx.select({ simulation: sscasnSimulations, formation: formations, version: sql<string>`${sscasnSimulations.updatedAt}::text` }).from(sscasnSimulations).innerJoin(formations, eq(formations.id, sscasnSimulations.formationId)).where(eq(sscasnSimulations.id, id));
    if (!found) throw gone();
    return found;
  });

/** Everything this person has in storage. Files belong to the simulation being worked on, so the rest can go. */
async function removeFiles(userId: string, keep: readonly string[] = []) {
  const bucket = (await supabaseForUser()).storage.from(BUCKET);
  const { data: files, error } = await bucket.list(userId);
  if (error) return log("warn", "documents.list_failed", { error: error.message });
  const paths = files.map((f) => `${userId}/${f.name}`).filter((p) => !keep.includes(p));
  if (!paths.length) return;
  const removed = await bucket.remove(paths);
  if (removed.error) log("warn", "documents.remove_failed", { error: removed.error.message });
}

export async function startSimulation(user: Owner, { formationId, biodata, samples }: { formationId: string; biodata: Partial<Biodata>; samples?: SampleSet }): Promise<string> {
  const documents: Documents = samples ? Object.fromEntries(KINDS.map((kind) => {
    const file = SAMPLE_SETS[samples][kind];
    return [kind, { name: file, size: SAMPLE_SIZES[file], type: file.endsWith(".pdf") ? "application/pdf" : "image/jpeg", sample: file }];
  })) : {};
  const id = await asServer(async (tx) => {
    const [formation] = await tx.select({ id: formations.id }).from(formations).where(eq(formations.id, formationId));
    if (!formation) throw new AppError(422, "NO_FORMATION", "Formasi ini sudah tidak ada. Pilih yang lain.");
    // The examples are free for everyone. With their own documents, a free account gets one simulation.
    if (!samples) {
      const [account] = await tx.select({ used: profiles.freeCheckUsedAt, vip: sql<boolean>`civitas_private.is_vip(${user.id}, ${user.session ?? null})` }).from(profiles).where(eq(profiles.id, user.id));
      if (account?.used && !account.vip) throw new AppError(403, "FREE_CHECK_USED", "Simulasi gratismu dengan dokumen sendiri sudah dipakai. Dengan VIP kamu bisa memulai lagi sepuasnya.");
    }
    const mine = and(eq(sscasnSimulations.userId, user.id), sql`${sscasnSimulations.sessionKey} is not distinct from ${user.session ?? null}`);
    // Unfinished ones are replaced. Of the finished ones, the latest few stay as history.
    await tx.delete(sscasnSimulations).where(and(mine, isNull(sscasnSimulations.verdict)));
    const recent = tx.select({ id: sscasnSimulations.id }).from(sscasnSimulations).where(mine).orderBy(desc(sscasnSimulations.createdAt)).limit(HISTORY - 1);
    await tx.delete(sscasnSimulations).where(and(mine, notInArray(sscasnSimulations.id, recent)));
    const [row] = await tx.insert(sscasnSimulations).values({ userId: user.id, sessionKey: user.session ?? null, formationId, biodata, documents }).returning({ id: sscasnSimulations.id });
    return row!.id;
  });
  if (!user.isDemo) await removeFiles(user.id);
  return id;
}

/** Changes made by the person, as the person: row-level security decides whether the row is theirs. */
export const changeSimulation = (user: Actor, id: string, values: { formationId?: string; biodata?: Biodata; placement?: Placement }) =>
  asUser(user, async (tx) => {
    const changed = await tx.update(sscasnSimulations).set(values).where(eq(sscasnSimulations.id, id)).returning({ id: sscasnSimulations.id });
    if (!changed.length) throw gone();
  });

const setDocuments = (userId: string, id: string, change: ReturnType<typeof sql>) =>
  asServer(async (tx) => {
    const changed = await tx.update(sscasnSimulations).set({ documents: change }).where(and(eq(sscasnSimulations.id, id), eq(sscasnSimulations.userId, userId))).returning({ id: sscasnSimulations.id });
    if (!changed.length) throw gone();
  });

export async function storeDocument(user: Owner, id: string, kind: DocumentKind, file: File) {
  if (user.isDemo) throw new AppError(403, "DEMO", "Akun demo dipakai bersama, jadi tidak bisa menyimpan dokumen. Pakai berkas contoh, atau buat akun sendiri.");
  const { simulation } = await loadSimulation(user, id);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const refused = refuse(kind, bytes);
  if (refused) throw new AppError(422, "REFUSED", refused);
  const type = sniff(bytes)!;
  const path = `${user.id}/${kind}-${crypto.randomUUID()}.${type === "application/pdf" ? "pdf" : "jpg"}`;
  const { error } = await (await supabaseForUser()).storage.from(BUCKET).upload(path, bytes, { contentType: type });
  if (error) {
    log("error", "documents.upload_failed", { error: error.message });
    throw new AppError(502, "UPLOAD_FAILED", "Dokumen gagal disimpan. Coba lagi sebentar lagi.");
  }
  const document = { name: file.name.slice(0, 100), size: bytes.byteLength, type, path };
  await setDocuments(user.id, id, sql`${sscasnSimulations.documents} || ${JSON.stringify({ [kind]: document })}::jsonb`);
  // After the row points at the new file, so a failure in between never leaves it pointing at nothing.
  await removeFiles(user.id, [path, ...KINDS.filter((k) => k !== kind).flatMap((k) => simulation.documents[k]?.path ?? [])]);
}

export async function removeDocument(user: Actor, id: string, kind: DocumentKind) {
  const { simulation } = await loadSimulation(user, id);
  await setDocuments(idOf(user), id, sql`${sscasnSimulations.documents} - ${kind}::text`);
  const path = simulation.documents[kind]?.path;
  if (path) await (await supabaseForUser()).storage.from(BUCKET).remove([path]);
}

/** Ends everything: the files, and every simulation with the names in it. */
export async function forgetEverything(user: Owner) {
  if (!user.isDemo) await removeFiles(user.id);
  await asUser(user, async (tx) => {
    const own = await tx.select({ id: sscasnSimulations.id }).from(sscasnSimulations);
    if (own.length) await tx.delete(sscasnSimulations).where(inArray(sscasnSimulations.id, own.map((r) => r.id)));
  });
}

export async function downloadDocument(path: string): Promise<Uint8Array> {
  const { data, error } = await (await supabaseForUser()).storage.from(BUCKET).download(path);
  if (error) {
    log("warn", "documents.download_failed", { error: error.message });
    throw new AppError(404, "NO_FILE", "Berkasnya sudah tidak ada. Unggah lagi.");
  }
  return new Uint8Array(await data.arrayBuffer());
}
