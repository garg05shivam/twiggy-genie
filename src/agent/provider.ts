import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { wrapLanguageModel, type LanguageModel } from "ai";

export type LlmProviderName = "gemini" | "groq";

export interface LlmConfig {
  provider: LlmProviderName;
  modelName: string;
  model: LanguageModel;
}

const PREFERRED_GROQ_MODELS = [
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.3-70b-versatile",
  "qwen/qwen3.8-27b",
];

let cachedGroqModels: { ids: string[]; fetchedAt: number } | null = null;

export function resetGroqModelCacheForTest() {
  cachedGroqModels = null;
}

export async function fetchAvailableGroqModels(
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<string[]> {
  const now = Date.now();
  if (cachedGroqModels && now - cachedGroqModels.fetchedAt < 5 * 60_000) {
    return cachedGroqModels.ids;
  }

  const res = await fetchFn("https://api.groq.com/openai/v1/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) {
    throw new Error(`Groq models check failed (${res.status})`);
  }
  const data = (await res.json()) as { data?: Array<{ id?: string }> };
  const ids = (data.data ?? [])
    .map((m) => m.id)
    .filter((id): id is string => Boolean(id));

  cachedGroqModels = { ids, fetchedAt: now };
  return ids;
}

export async function resolveAvailableGroqModelId(
  preferred = process.env.GROQ_MODEL || "openai/gpt-oss-120b",
  apiKey = process.env.GROQ_API_KEY || "",
  fetchFn: typeof fetch = fetch
): Promise<string> {
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured");
  }
  const available = await fetchAvailableGroqModels(apiKey, fetchFn);
  if (available.includes(preferred)) {
    return preferred;
  }
  for (const candidate of PREFERRED_GROQ_MODELS) {
    if (available.includes(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `Requested GROQ_MODEL '${preferred}' is not available. Available models: ${available.join(", ") || "none"}`
  );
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
  maxAttempts = 2,
  baseDelayMs = 800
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
      const jitter = Math.floor(Math.random() * 300);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

type RawLanguageModel = Exclude<LanguageModel, string>;

export function formatRateLimitMessage(err?: unknown): string {
  const detail =
    err instanceof Error && err.message && !isRateLimitError(err)
      ? ` (${err.message})`
      : "";
  return `AI chat providers are temporarily rate-limited${detail} — please try again in a minute. Your cart is saved, and your bill (Preview order → Confirm order) and the /mcp server still work normally.`;
}

export function wrapModelWithRetry(
  model: RawLanguageModel,
  retryFn: typeof withRetry = withRetry,
  fallbackResolver?: () => Promise<RawLanguageModel | null>
): LanguageModel {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v3",
      wrapGenerate: async ({ doGenerate, params }) => {
        try {
          return await retryFn(async () => await doGenerate());
        } catch (primaryErr) {
          if (!isRateLimitError(primaryErr)) {
            throw primaryErr;
          }
          if (!fallbackResolver) {
            throw new Error(formatRateLimitMessage(primaryErr));
          }
          try {
            const fbModel = await fallbackResolver();
            if (!fbModel) throw primaryErr;
            return await retryFn(async () => await (fbModel as unknown as { doGenerate: (p: unknown) => ReturnType<typeof doGenerate> }).doGenerate(params));
          } catch (fbErr) {
            throw new Error(formatRateLimitMessage(fbErr));
          }
        }
      },
      wrapStream: async ({ doStream, params }) => {
        try {
          return await retryFn(async () => await doStream());
        } catch (primaryErr) {
          if (!isRateLimitError(primaryErr)) {
            throw primaryErr;
          }
          if (!fallbackResolver) {
            throw new Error(formatRateLimitMessage(primaryErr));
          }
          try {
            const fbModel = await fallbackResolver();
            if (!fbModel) throw primaryErr;
            return await retryFn(async () => await (fbModel as unknown as { doStream: (p: unknown) => ReturnType<typeof doStream> }).doStream(params));
          } catch (fbErr) {
            throw new Error(formatRateLimitMessage(fbErr));
          }
        }
      },
    },
  });
}

export function getLlmConfig(): LlmConfig {
  const rawProvider = (process.env.LLM_PROVIDER || "gemini").trim().toLowerCase();
  const provider: LlmProviderName = rawProvider === "groq" ? "groq" : "gemini";

  if (provider === "groq") {
    const modelName = process.env.GROQ_MODEL || process.env.LLM_MODEL || "openai/gpt-oss-120b";
    return {
      provider,
      modelName,
      model: wrapModelWithRetry(groq(modelName)),
    };
  }

  const modelName = process.env.LLM_MODEL || "gemini-2.5-flash";
  const groqFallbackResolver = process.env.GROQ_API_KEY
    ? async () => {
        const groqModelId = await resolveAvailableGroqModelId();
        return groq(groqModelId);
      }
    : undefined;

  return {
    provider,
    modelName,
    model: wrapModelWithRetry(google(modelName), withRetry, groqFallbackResolver),
  };
}
