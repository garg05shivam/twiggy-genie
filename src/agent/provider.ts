import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export type LlmProviderName = "gemini" | "groq";

export interface LlmConfig {
  provider: LlmProviderName;
  modelName: string;
  model: LanguageModel;
}

export function getLlmConfig(): LlmConfig {
  const rawProvider = (process.env.LLM_PROVIDER || "gemini").trim().toLowerCase();
  const provider: LlmProviderName = rawProvider === "groq" ? "groq" : "gemini";

  if (provider === "groq") {
    const modelName = process.env.LLM_MODEL || "llama-3.3-70b-versatile";
    return {
      provider,
      modelName,
      model: groq(modelName),
    };
  }

  const modelName = process.env.LLM_MODEL || "gemini-2.5-flash";
  return {
    provider,
    modelName,
    model: google(modelName),
  };
}

export function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { statusCode?: number; status?: number; message?: string; code?: string };
  if (e.statusCode === 429 || e.status === 429) return true;
  const msg = (e.message || "").toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("too many requests")
  );
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 4,
  baseDelayMs = 1500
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
