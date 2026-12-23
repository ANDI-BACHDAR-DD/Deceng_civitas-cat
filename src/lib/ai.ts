import "server-only";
import { createGoogle } from "@ai-sdk/google";
import { APICallError, generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output, RetryError, type LanguageModel, type ModelMessage } from "ai";
import type { z } from "zod";
import { env } from "./env";
import { AppError } from "./errors";
import { log } from "./log";

/** The spec names gemini-2.5-flash, which Google no longer offers to new API keys. GEMINI_MODEL overrides this. */
export const DEFAULT_AI_MODEL = "gemini-3.6-flash";
/** Tried when the first model is overloaded or slow. */
export const FALLBACK_AI_MODEL = "gemini-3.5-flash-lite";

export const aiConfigured = () => !!env().GEMINI_API_KEY;

export function geminiModels(): LanguageModel[] {
  const { GEMINI_API_KEY: apiKey, GEMINI_MODEL: main = DEFAULT_AI_MODEL } = env();
  if (!apiKey) throw new AppError(503, "AI_DISABLED", "AI belum diaktifkan di situs ini.");
  const google = createGoogle({ apiKey });
  return [...new Set([main, FALLBACK_AI_MODEL])].map((id) => google(id));
}

type Question<T> = {
  task: string; schema: z.ZodType<T>; system: string; content: Extract<ModelMessage, { role: "user" }>["content"];
  /** How long all models together may take, and how long the first one may before the next is asked. */
  deadlineMs: number; patienceMs: number; thinking: "low" | "medium"; temperature?: number;
};

/** Asks one model after the other for an answer that fits the schema. */
export async function askAi<T>(models: LanguageModel[], { task, schema, system, content, deadlineMs, patienceMs, thinking, temperature = 0 }: Question<T>): Promise<T> {
  const deadline = Date.now() + deadlineMs;
  for (const [index, model] of models.entries()) {
    const last = index === models.length - 1;
    const left = deadline - Date.now();
    if (left < 3_000) break;
    try {
      const { output } = await generateText({
        model, output: Output.object({ schema }), system, temperature, messages: [{ role: "user", content }],
        // With another model waiting, retrying an overloaded one only spends its time.
        maxRetries: last ? 1 : 0,
        abortSignal: AbortSignal.timeout(last ? left : Math.min(left, patienceMs)),
        providerOptions: { google: { thinkingConfig: { thinkingLevel: thinking } } },
      });
      return output;
    } catch (error) {
      const failure = toAppError(error);
      if (last || !["AI_BUSY", "AI_TIMEOUT", "AI_BAD_OUTPUT"].includes(failure.code)) throw failure;
      log("warn", "ai.fallback", { reason: failure.code, task });
    }
  }
  throw timedOut();
}

const timedOut = () => new AppError(504, "AI_TIMEOUT", "AI terlalu lama menjawab. Coba lagi sebentar lagi.");

/** The provider's own message can name the model, the quota or the key, so it only goes to the log. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (RetryError.isInstance(error)) return toAppError(error.lastError);
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return timedOut();
  if (APICallError.isInstance(error) && (error.statusCode === 429 || error.statusCode === 503)) return new AppError(503, "AI_BUSY", "Layanan AI sedang penuh. Coba lagi sebentar lagi.");
  if (NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error)) {
    // Not the error itself: it carries the answer, which can hold someone's name.
    log("warn", "ai.bad_output");
    return new AppError(502, "AI_BAD_OUTPUT", "AI tidak memberi jawaban yang bisa dibaca. Coba lagi.");
  }
  log("error", "ai.failed", { status: APICallError.isInstance(error) ? error.statusCode : undefined, error });
  return new AppError(502, "AI_FAILED", "AI sedang tidak bisa membantu. Coba lagi sebentar lagi.");
}
