import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { wrapLanguageModel, type LanguageModel } from "ai";

export type LlmProviderName = "gemini" | "groq";

export interface LlmConfig {
  provider: LlmProviderName;
  modelName: string;
  model: LanguageModel;
}

export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    statusCode?: number;
    status?: number;
    message?: string;
    code?: string | number;
    isRetryable?: boolean;
  };
  if (e.isRetryable) return true;
  if (
    e.statusCode === 429 ||
    e.status === 429 ||
    e.statusCode === 503 ||
    e.status === 503 ||
    e.statusCode === 502
  ) {
    return true;
  }
  const msg = (e.message || "").toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("too many requests") ||
    msg.includes("no output generated")
  );
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 5,
  baseDelayMs = 2000
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isRateLimitError(err) || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 500);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

/**
 * Wraps only the individual LanguageModel call (doGenerate / doStream) with retry/backoff,
 * so a failed model step never re-runs tools that already executed in earlier steps.
 */
export function wrapModelWithRetry(
  model: Exclude<LanguageModel, string>,
  retryFn: typeof withRetry = withRetry
): LanguageModel {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",
      wrapGenerate: async ({ doGenerate }) => retryFn(async () => await doGenerate()),
      wrapStream: async ({ doStream }) => retryFn(async () => await doStream()),
    },
  });
}

export function getLlmConfig(): LlmConfig {
  const rawProvider = (process.env.LLM_PROVIDER || "gemini").trim().toLowerCase();
  const provider: LlmProviderName = rawProvider === "groq" ? "groq" : "gemini";

  if (provider === "groq") {
    const modelName = process.env.LLM_MODEL || "llama-3.3-70b-versatile";
    return {
      provider,
      modelName,
      model: wrapModelWithRetry(groq(modelName)),
    };
  }

  const modelName = process.env.LLM_MODEL || "gemini-2.5-flash";
  return {
    provider,
    modelName,
    model: wrapModelWithRetry(google(modelName)),
  };
}
