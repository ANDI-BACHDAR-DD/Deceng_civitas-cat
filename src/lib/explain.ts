import { AppError } from "./errors";
import { log } from "./log";

/** What a server action tells the person. Only messages written for them get through; the rest is logged. */
export function explain(action: string, error: unknown): string {
  if (error instanceof AppError) return error.message;
  log("error", "action.failed", { action, error });
  return "Ada masalah di server kami. Coba lagi sebentar lagi.";
}
