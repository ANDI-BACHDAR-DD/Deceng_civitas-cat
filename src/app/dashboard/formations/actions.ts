"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth";
import { asUser } from "@/lib/db/client";
import { formations, profiles } from "@/lib/db/schema";

export async function aimFor(form: FormData): Promise<void> {
  const { user } = await requireMember("/dashboard/formations");
  const id = z.uuid().parse(form.get("formationId"));
  await asUser(user.id, async (tx) => {
    const [formation] = await tx.select({ id: formations.id }).from(formations).where(eq(formations.id, id));
    if (formation) await tx.update(profiles).set({ targetFormationId: id }).where(eq(profiles.id, user.id));
  });
  revalidatePath("/dashboard", "layout");
}
