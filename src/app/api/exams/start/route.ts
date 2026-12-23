import { z } from "zod";
import { currentUser, ensureProfile } from "@/lib/auth";
import { ensureBank } from "@/lib/bank/load";
import { AppError } from "@/lib/errors";
import { startExam } from "@/lib/exam/engine";
import { route } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

export const POST = route("exam-start", async (request) => {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesimu sudah berakhir. Masuk lagi.");
  const { packageId } = z.object({ packageId: z.uuid() }).parse(await request.json());
  await rateLimit("exam-start", `${user.id}:${user.session ?? ""}`, 30, 3600);
  await ensureBank();
  await ensureProfile(user);
  return Response.json({ ok: true, ...(await startExam(user, packageId)) }, { headers: { "Cache-Control": "no-store" } });
});
