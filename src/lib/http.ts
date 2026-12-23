import { z } from "zod";
import { AppError } from "./errors";
import { log } from "./log";

/** Wraps a route handler with one error shape and one log line for unexpected failures. */
export const route = <Context = unknown>(name: string, handler: (request: Request, context: Context) => Promise<Response>) => async (request: Request, context: Context): Promise<Response> => {
  try {
    return await handler(request, context);
  } catch (error) {
    const reply = (status: number, code: string, message: string, headers?: Record<string, string>) => Response.json({ ok: false, error: { code, message } }, { status, headers: { "Cache-Control": "no-store", ...headers } });
    if (error instanceof AppError) return reply(error.status, error.code, error.message, error.extra.headers);
    if (error instanceof z.ZodError || error instanceof SyntaxError) return reply(422, "INVALID_BODY", "Permintaannya tidak lengkap. Muat ulang halaman, lalu coba lagi.");
    log("error", "route.failed", { route: name, requestId: request.headers.get("x-vercel-id"), error });
    return reply(500, "INTERNAL", "Ada masalah di server kami. Coba lagi sebentar lagi.");
  }
};
