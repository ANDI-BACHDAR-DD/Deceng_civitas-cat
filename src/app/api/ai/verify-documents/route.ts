import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { clientIp } from "@/lib/rate-limit";
import { SELF_CHECKS, type SelfCheckId } from "@/lib/sscasn/judge";
import { verify } from "@/lib/sscasn/verify";

export const maxDuration = 60;

const body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("ai"), simulationId: z.uuid(), consent: z.boolean().default(false) }),
  z.object({ mode: z.literal("self"), simulationId: z.uuid(), checks: z.partialRecord(z.enum(Object.keys(SELF_CHECKS) as [SelfCheckId, ...SelfCheckId[]]), z.boolean()) }),
]);

/** The files are not in the request: the server takes them from the simulation, so nobody can have another file judged. */
export const POST = route("verify-documents", async (request) => {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesimu sudah berakhir. Masuk lagi.");
  const result = await verify(user.id, { ...body.parse(await request.json()), ip: clientIp(request.headers) });
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
});
