import { describe, it, expect } from "vitest";
import { extractConversationConstraints } from "@/agent/constraints";
import { wrapModelWithRetry } from "@/agent/provider";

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

describe("Per-model-call retry wrapper", () => {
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
});
