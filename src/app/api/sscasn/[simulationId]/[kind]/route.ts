import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { appUrl } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";
import { KINDS } from "@/lib/sscasn/documents";
import { downloadDocument, loadSimulation } from "@/lib/sscasn/store";

/** Shows a person their own document. No signed link is made, so there is none that could be shared or leak. */
export const GET = route("document", async (_: Request, { params }: RouteContext<"/api/sscasn/[simulationId]/[kind]">) => {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesimu sudah berakhir. Masuk lagi.");
  const { simulationId, kind } = z.object({ simulationId: z.uuid(), kind: z.enum(KINDS) }).parse(await params);
  const { simulation } = await loadSimulation(user.id, simulationId);
  const document = simulation.documents[kind];
  if (document?.sample) return Response.redirect(appUrl(`/contoh/${document.sample}`), 307);
  if (!document?.path) throw new AppError(404, "NO_FILE", "Dokumen ini belum diunggah.");
  const bytes = await downloadDocument(document.path);
  return new Response(Buffer.from(bytes), { headers: { "Content-Type": document.type, "Content-Disposition": "inline", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
});
