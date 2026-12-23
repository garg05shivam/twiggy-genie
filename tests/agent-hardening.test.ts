import { describe, it, expect, beforeEach } from "vitest";
import { extractConversationConstraints } from "@/agent/constraints";
import { resolvePlaceOrderHighValueAck } from "@/agent/genie";
import {
  resetGroqModelCacheForTest,
  resolveAvailableGroqModelId,
  wrapModelWithRetry,
} from "@/agent/provider";

describe("Conversation constraints extraction", () => {
  it("captures allergies and strictest budget across multiple user turns", () => {
    const c = extractConversationConstraints([
      "order something spicy under ₹300, no peanuts",
      "actually make it 250 ke andar and also avoid milk",
    ]);
    expect(c.excludeAllergens).toEqual(["dairy", "peanut"]);
    expect(c.maxTotal).toBe(250);
  });

  it("handles allergic-to and *-free phrasing without false positives", () => {
    const c = extractConversationConstraints([
      "chinese food, I am allergic to soy and gluten free",
    ]);
    expect(c.excludeAllergens).toEqual(["gluten", "soy"]);
    expect(c.maxTotal).toBeNull();
  });
});

describe("Per-model-call retry & Gemini -> Groq fallback", () => {
  beforeEach(() => {
    resetGroqModelCacheForTest();
  });

  it("retries only the failing model call without re-running completed steps", async () => {
    let calls = 0;
    const fakeModel = {
      specificationVersion: "v3",
      provider: "test",
      modelId: "test-model",
      supportedUrls: {},
      doGenerate: async () => {
        calls += 1;
        if (calls === 1) {
          const err = new Error("503 UNAVAILABLE");
          (err as Error & { statusCode: number }).statusCode = 503;
          throw err;
        }
        return {
          content: [{ type: "text", text: "ok" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      },
      doStream: async () => {
        throw new Error("not used");
      },
    };

    const wrapped = wrapModelWithRetry(fakeModel as never, (fn) => fn().catch(() => fn()));
    const res = await (
      wrapped as unknown as {
        doGenerate: (opts: { prompt: unknown[] }) => Promise<{ content: Array<{ text: string }> }>;
      }
    ).doGenerate({ prompt: [] });
    expect(calls).toBe(2);
    expect(res.content[0].text).toBe("ok");
  });

  it("falls back to Groq on 429 quota error and shows clear message if both fail", async () => {
    let geminiCalls = 0;
    let groqCalls = 0;

    const quotaGemini = {
      specificationVersion: "v3",
      provider: "google",
      modelId: "gemini-2.5-flash",
      supportedUrls: {},
      doGenerate: async () => {
        geminiCalls += 1;
        const err = new Error("429 RESOURCE_EXHAUSTED");
        (err as Error & { statusCode: number }).statusCode = 429;
        throw err;
      },
      doStream: async () => {
        throw new Error("not used");
      },
    };

    const workingGroq = {
      specificationVersion: "v3",
      provider: "groq",
      modelId: "openai/gpt-oss-120b",
      supportedUrls: {},
      doGenerate: async () => {
        groqCalls += 1;
        return {
          content: [{ type: "text", text: "groq-ok" }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
          warnings: [],
        };
      },
      doStream: async () => {
        throw new Error("not used");
      },
    };

    const wrappedOk = wrapModelWithRetry(
      quotaGemini as never,
      async (fn) => fn(),
      async () => workingGroq as never
    );
    const res = await (
      wrappedOk as unknown as {
        doGenerate: (opts: { prompt: unknown[] }) => Promise<{ content: Array<{ text: string }> }>;
      }
    ).doGenerate({ prompt: [] });
    expect(geminiCalls).toBe(1);
    expect(groqCalls).toBe(1);
    expect(res.content[0].text).toBe("groq-ok");

    const failingGroq = {
      ...workingGroq,
      doGenerate: async () => {
        const err = new Error("429 Groq TPM limit");
        (err as Error & { statusCode: number }).statusCode = 429;
        throw err;
      },
    };
    const wrappedBothFail = wrapModelWithRetry(
      quotaGemini as never,
      async (fn) => fn(),
      async () => failingGroq as never
    );
    await expect(
      (
        wrappedBothFail as unknown as {
          doGenerate: (opts: { prompt: unknown[] }) => Promise<unknown>;
        }
      ).doGenerate({ prompt: [] })
    ).rejects.toThrow("Your bill (Preview order → Confirm order) and the /mcp server still work normally.");
  });

  it("checks Groq /models endpoint and selects available GROQ_MODEL", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          data: [{ id: "openai/gpt-oss-20b" }, { id: "openai/gpt-oss-120b" }],
        }),
        { status: 200 }
      );

    const chosen = await resolveAvailableGroqModelId(
      "openai/gpt-oss-120b",
      "fake-key",
      mockFetch as typeof fetch
    );
    expect(chosen).toBe("openai/gpt-oss-120b");

    const fallbackChosen = await resolveAvailableGroqModelId(
      "nonexistent-model",
      "fake-key",
      mockFetch as typeof fetch
    );
    expect(fallbackChosen).toBe("openai/gpt-oss-120b");
  });
});

describe("High-value (> ₹2,000) two-step approval state transition", () => {
  it("forces acknowledge_high_value=false on first confirmation and true on second confirmation even if omitted", () => {
    // First "yes": warning not yet shown -> must force false so server shows warning
    expect(
      resolvePlaceOrderHighValueAck(
        { requiresExtraConfirmation: true, highValueWarningShown: false },
        true
      )
    ).toBe(false);

    // Second "yes": warning already shown -> must force true even if LLM omits flag
    expect(
      resolvePlaceOrderHighValueAck(
        { requiresExtraConfirmation: true, highValueWarningShown: true },
        undefined
      )
    ).toBe(true);

    // Normal order under ₹2,000: preserves passed boolean
    expect(
      resolvePlaceOrderHighValueAck(
        { requiresExtraConfirmation: false, highValueWarningShown: false },
        false
      )
    ).toBe(false);
  });
});
