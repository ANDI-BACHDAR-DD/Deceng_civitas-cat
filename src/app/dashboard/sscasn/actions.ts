"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DEMO_FORMATION } from "@/lib/bank/formations";
import { requireMember } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { explain } from "@/lib/explain";
import { fieldErrors, type FormState } from "@/lib/form";
import { KINDS } from "@/lib/sscasn/documents";
import { biodataSchema, placementSchema, type Biodata, type Placement } from "@/lib/sscasn/schemas";
import { changeSimulation, forgetEverything, removeDocument, startSimulation, storeDocument } from "@/lib/sscasn/store";
import { SAMPLE_BIODATA } from "@/lib/sscasn/samples";

const PAGE = "/dashboard/sscasn";
const member = () => requireMember(PAGE);
const NO_FORMATION = "Pilih formasi yang ingin kamu lamar.";

/** With the applicant's own documents, or with one of the example sets, which are written for the demo formation. */
export async function start(_: FormState, form: FormData): Promise<FormState> {
  const { user, profile } = await member();
  const samples = z.enum(["good", "flawed"]).safeParse(form.get("samples"));
  const formation = z.uuid().safeParse(form.get("formationId"));
  if (!samples.success && !formation.success) return { fields: { formationId: NO_FORMATION } };
  const biodata: Partial<Biodata> = samples.success ? SAMPLE_BIODATA
    : { fullName: profile.fullName, ...(profile.educationLevel && { educationLevel: profile.educationLevel }), ...(profile.majorName && { majorName: profile.majorName }) };
  try {
    await startSimulation(user, samples.success ? { formationId: DEMO_FORMATION.id, biodata, samples: samples.data } : { formationId: formation.data!, biodata });
  } catch (error) {
    return { error: explain("sscasn.start", error) };
  }
  redirect(`${PAGE}?langkah=${samples.success ? "dokumen" : "biodata"}`);
}

export async function chooseFormation(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user } = await member();
  const formationId = z.uuid().safeParse(form.get("formationId"));
  if (!formationId.success) return { fields: { formationId: NO_FORMATION } };
  try {
    await changeSimulation(user.id, z.uuid().parse(id), { formationId: formationId.data });
  } catch (error) {
    return { error: explain("sscasn.formation", error) };
  }
  redirect(`${PAGE}?langkah=biodata`);
}

export async function saveBiodata(id: string, _: FormState, form: FormData): Promise<FormState> {
  const { user } = await member();
  const parsed = biodataSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  try {
    await changeSimulation(user.id, z.uuid().parse(id), { biodata: parsed.data });
  } catch (error) {
    return { error: explain("sscasn.biodata", error) };
  }
  redirect(`${PAGE}?langkah=dokumen`);
}

export async function upload(id: string, kind: string, form: FormData): Promise<FormState> {
  const { user } = await member();
  try {
    const file = form.get("file");
    if (!(file instanceof File) || !file.size) throw new AppError(422, "NO_FILE", "Pilih berkasnya dulu.");
    await storeDocument(user, z.uuid().parse(id), z.enum(KINDS).parse(kind), file);
  } catch (error) {
    return { error: explain("sscasn.upload", error) };
  }
  revalidatePath(PAGE);
  return {};
}

export async function remove(id: string, kind: string): Promise<FormState> {
  const { user } = await member();
  try {
    await removeDocument(user.id, z.uuid().parse(id), z.enum(KINDS).parse(kind));
  } catch (error) {
    return { error: explain("sscasn.remove", error) };
  }
  revalidatePath(PAGE);
  return {};
}

export async function savePlacement(id: string, placement: Placement): Promise<FormState> {
  const { user } = await member();
  try {
    await changeSimulation(user.id, z.uuid().parse(id), { placement: placementSchema.parse(placement) });
  } catch (error) {
    return { error: explain("sscasn.placement", error) };
  }
  revalidatePath(PAGE);
  return { success: "Posisi tersimpan." };
}

export async function forget(): Promise<void> {
  const { user } = await member();
  await forgetEverything(user);
  redirect(PAGE);
}
