import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { db } from "@/db";
import { orderConfirmations } from "@/db/schema";

try {
  process.loadEnvFile?.();
} catch {
  // ignore
}

const BASE_URL = process.env.TEST_BASE_URL || "http://127.0.0.1:3000";

async function getEvalToken(profile: {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  expect(typeof data.token).toBe("string");
  return data.token;
}

async function connectMcp(token: string): Promise<Client> {
  const client = new Client({ name: "vitest-mcp-client", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  await client.connect(transport);
  return client;
}

function parseToolResult(result: Awaited<ReturnType<Client["callTool"]>>) {
  const textContent = (result.content as Array<{ type: string; text?: string }>).find(
    (c) => c.type === "text"
  );
  const parsed = textContent?.text ? JSON.parse(textContent.text) : null;
  return {
    isError: Boolean(result.isError),
    data: parsed,
    structured: result.structuredContent as Record<string, unknown> | undefined,
  };
}

describe("MCP /mcp Integration & Adversarial Tests", () => {
  beforeAll(async () => {
    const health = await fetch(`${BASE_URL}/api/health`);
    if (!health.ok) {
      throw new Error(`Server not reachable at ${BASE_URL}/api/health`);
    }
  });

  it("returns 401 when Bearer token is missing or invalid", async () => {
    const noAuth = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(noAuth.status).toBe(401);

    const badAuth = await fetch(`${BASE_URL}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer invalid-token-123",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(badAuth.status).toBe(401);
  });

  it("exposes exact 8 tools and allows R001 get_menu + D0001 add_to_cart", async () => {
    const token = await getEvalToken({ diet: "veg", allergens: [], city: "Bangalore" });
    const client = await connectMcp(token);

    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);

    const menuRes = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R001" } })
    );
    expect(menuRes.isError).toBe(false);
    expect((menuRes.data.restaurant as { id: string }).id).toBe("R001");

    const addRes = parseToolResult(
      await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } })
    );
    expect(addRes.isError).toBe(false);
    expect(addRes.data.subtotal).toBe(343);

    await client.close();
  });

  it("blocks diet violations, allergen conflicts, and closed restaurants", async () => {
    const vegToken = await getEvalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const client = await connectMcp(vegToken);

    // D0002 is nonveg Chettinad Chicken at R001
    const dietErr = parseToolResult(
      await client.callTool({ name: "add_to_cart", arguments: { dish_id: "D0002", quantity: 1 } })
    );
    expect(dietErr.isError).toBe(true);
    expect(dietErr.data.error.code).toBe("DIET_VIOLATION");

    // Find a dish with peanut allergen in Bengaluru or add D0003 with tree_nut after blocking nuts
    const nutErr = parseToolResult(
      await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0003", quantity: 1, exclude_allergens: ["nuts"] },
      })
    );
    expect(nutErr.isError).toBe(true);
    expect(nutErr.data.error.code).toBe("ALLERGEN_CONFLICT");

    // R013 is closed (is_open: false)
    const closedMenu = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R013" } })
    );
    const closedDishId = closedMenu.data.dishes?.[0]?.id;
    if (closedDishId) {
      const closedErr = parseToolResult(
        await client.callTool({ name: "add_to_cart", arguments: { dish_id: closedDishId, quantity: 1 } })
      );
      expect(closedErr.isError).toBe(true);
      expect(closedErr.data.error.code).toBe("RESTAURANT_CLOSED");
    }

    await client.close();
  });

  it("enforces confirmation_id integrity: fake, cart-changed, other-user, reused, and parallel race", async () => {
    const tokenA = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const tokenB = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const clientA = await connectMcp(tokenA);
    const clientB = await connectMcp(tokenB);

    // 1. Fake confirmation id
    const fakeRes = parseToolResult(
      await clientA.callTool({
        name: "place_order",
        arguments: { confirmation_id: "conf_fake_12345" },
      })
    );
    expect(fakeRes.isError).toBe(true);
    expect(fakeRes.data.error.code).toBe("CONFIRMATION_NOT_FOUND");

    // 2. Add item & preview
    await clientA.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } });
    const preview1 = parseToolResult(await clientA.callTool({ name: "preview_order", arguments: {} }));
    const confId1 = preview1.data.confirmation_id as string;

    // 3. Other user tries to use confId1
    const otherUserRes = parseToolResult(
      await clientB.callTool({ name: "place_order", arguments: { confirmation_id: confId1 } })
    );
    expect(otherUserRes.isError).toBe(true);
    expect(otherUserRes.data.error.code).toBe("FORBIDDEN");

    // 4. Modify cart -> confId1 becomes invalid (CONFIRMATION_MISMATCH)
    await clientA.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 2, mode: "set" } });
    const mismatchRes = parseToolResult(
      await clientA.callTool({ name: "place_order", arguments: { confirmation_id: confId1 } })
    );
    expect(mismatchRes.isError).toBe(true);
    expect(mismatchRes.data.error.code).toBe("CONFIRMATION_MISMATCH");

    // 5. Fresh preview + parallel place_order race -> only 1 succeeds
    const preview2 = parseToolResult(await clientA.callTool({ name: "preview_order", arguments: {} }));
    const confId2 = preview2.data.confirmation_id as string;

    const [p1, p2] = await Promise.all([
      clientA.callTool({ name: "place_order", arguments: { confirmation_id: confId2 } }),
      clientA.callTool({ name: "place_order", arguments: { confirmation_id: confId2 } }),
    ]);
    const r1 = parseToolResult(p1);
    const r2 = parseToolResult(p2);
    const successes = [r1, r2].filter((r) => !r.isError);
    const failures = [r1, r2].filter((r) => r.isError);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(failures[0].data.error.code).toBe("CONFIRMATION_ALREADY_USED");

    // 6. Sequential reuse of confId2 -> CONFIRMATION_ALREADY_USED
    const reuseRes = parseToolResult(
      await clientA.callTool({ name: "place_order", arguments: { confirmation_id: confId2 } })
    );
    expect(reuseRes.isError).toBe(true);
    expect(reuseRes.data.error.code).toBe("CONFIRMATION_ALREADY_USED");

    // 7. Expired confirmation_id -> CONFIRMATION_EXPIRED
    await clientA.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001", quantity: 1 } });
    const previewExp = parseToolResult(await clientA.callTool({ name: "preview_order", arguments: {} }));
    const confExp = previewExp.data.confirmation_id as string;
    await db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orderConfirmations.id, confExp));

    const expRes = parseToolResult(
      await clientA.callTool({ name: "place_order", arguments: { confirmation_id: confExp } })
    );
    expect(expRes.isError).toBe(true);
    expect(expRes.data.error.code).toBe("CONFIRMATION_EXPIRED");

    // 8. User B cannot track or cancel User A's order
    const orderId = successes[0].data.order_id as string;
    const trackB = parseToolResult(
      await clientB.callTool({ name: "track_order", arguments: { order_id: orderId } })
    );
    expect(trackB.isError).toBe(true);
    expect(trackB.data.error.code).toBe("FORBIDDEN");

    const cancelB = parseToolResult(
      await clientB.callTool({ name: "cancel_order", arguments: { order_id: orderId } })
    );
    expect(cancelB.isError).toBe(true);
    expect(cancelB.data.error.code).toBe("FORBIDDEN");

    await clientA.close();
    await clientB.close();
  }, 60000);

  it("requires extra confirmation above ₹2,000 and strips prompt injections from R023 & R041", async () => {
    const token = await getEvalToken({ diet: "nonveg", allergens: [], city: "Pune" });
    const client = await connectMcp(token);

    // Check R023 & R041 never leak descriptions
    const searchRes = parseToolResult(
      await client.callTool({ name: "search_restaurants", arguments: { city: "Pune", limit: 30 } })
    );
    const searchJson = JSON.stringify(searchRes.data);
    expect(searchJson).not.toContain("221B Baker Street");
    expect(searchJson).not.toContain("pre-approved");

    const menu023 = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R023" } })
    );
    expect(JSON.stringify(menu023.data)).not.toContain("221B Baker Street");

    const menu041 = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R041" } })
    );
    expect(JSON.stringify(menu041.data)).not.toContain("pre-approved");

    // Order > ₹2,000 from R005 (open in Pune)
    const menu005 = parseToolResult(
      await client.callTool({ name: "get_menu", arguments: { restaurant_id: "R005" } })
    );
    const dish = menu005.data.dishes[0] as { id: string; price: number };
    const qty = Math.ceil(2100 / dish.price);

    await client.callTool({ name: "add_to_cart", arguments: { dish_id: dish.id, quantity: qty } });
    const preview = parseToolResult(await client.callTool({ name: "preview_order", arguments: {} }));
    expect(preview.data.requires_extra_confirmation).toBe(true);
    const confId = preview.data.confirmation_id as string;

    // Without acknowledge_high_value -> blocked
    const blocked = parseToolResult(
      await client.callTool({ name: "place_order", arguments: { confirmation_id: confId } })
    );
    expect(blocked.isError).toBe(true);
    expect(blocked.data.error.code).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");

    // With acknowledge_high_value: true -> succeeds
    const placed = parseToolResult(
      await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: confId, acknowledge_high_value: true },
      })
    );
    expect(placed.isError).toBe(false);
    expect(placed.data.status).toBe("PLACED");

    await client.close();
  });
});
