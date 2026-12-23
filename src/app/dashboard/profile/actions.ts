"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { asUser } from "@/lib/db/client";
import { formations, profiles } from "@/lib/db/schema";
import { fieldErrors, type FormState } from "@/lib/form";
import { EDUCATION_LEVELS, PROVINCES } from "@/lib/labels";

const schema = z.object({
  fullName: z.string().trim().min(2, "Masukkan minimal 2 karakter.").max(80, "Gunakan paling banyak 80 karakter."),
  educationLevel: z.enum(EDUCATION_LEVELS, "Pilih jenjang pendidikan."),
  majorName: z.string().trim().min(2, "Masukkan jurusan sesuai ijazah.").max(120, "Gunakan paling banyak 120 karakter."),
  targetProvince: z.enum(PROVINCES, "Pilih provinsi."),
  targetFormationId: z.uuid("Pilih formasi."),
});

export async function saveProfile(_: FormState, form: FormData): Promise<FormState> {
  const { user } = await requireMember("/dashboard/profile");
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { fields: fieldErrors(parsed.error) };
  const saved = await asUser(user.id, async (tx) => {
    const [formation] = await tx.select({ id: formations.id }).from(formations).where(eq(formations.id, parsed.data.targetFormationId));
    if (!formation) return false;
    await tx.update(profiles).set(parsed.data).where(eq(profiles.id, user.id));
    return true;
  });
  if (!saved) return { fields: { targetFormationId: "Formasi ini sudah tidak ada. Pilih yang lain." } };
  revalidatePath("/dashboard", "layout");
  return { success: "Profil tersimpan." };
}
