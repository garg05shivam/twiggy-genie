import { describe, it, expect, beforeAll } from "vitest";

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
}) {
  const res = await fetch(`${BASE_URL}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  return data.token;
}

describe("REST Commerce Endpoints", () => {
  beforeAll(async () => {
    const health = await fetch(`${BASE_URL}/api/health`);
    if (!health.ok) {
      throw new Error(`Server not reachable at ${BASE_URL}/api/health`);
    }
  });

  it("rejects unauthenticated requests with 401", async () => {
    const endpoints = [
      ["GET", "/api/restaurants"],
      ["GET", "/api/restaurants/R001/menu"],
      ["GET", "/api/cart"],
      ["POST", "/api/cart"],
      ["POST", "/api/orders/preview"],
      ["POST", "/api/orders/place"],
      ["GET", "/api/orders"],
    ] as const;

    for (const [method, path] of endpoints) {
      const res = await fetch(`${BASE_URL}${path}`, { method });
      expect(res.status).toBe(401);
    }
  });

  it("supports search -> menu -> cart -> preview -> place -> track -> cancel with ownership checks", async () => {
    const tokenA = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const tokenB = await getEvalToken({ diet: "veg", allergens: [], city: "Bengaluru" });
    const headersA = {
      Authorization: `Bearer ${tokenA}`,
      "Content-Type": "application/json",
    };
    const headersB = {
      Authorization: `Bearer ${tokenB}`,
      "Content-Type": "application/json",
    };

    // Search restaurants
    const searchRes = await fetch(`${BASE_URL}/api/restaurants?city=Bengaluru&limit=5`, {
      headers: headersA,
    });
    expect(searchRes.status).toBe(200);
    const searchData = await searchRes.json();
    expect(searchData.restaurants.length).toBeGreaterThan(0);
    expect(JSON.stringify(searchData)).not.toContain("description");

    // Get menu for R001
    const menuRes = await fetch(`${BASE_URL}/api/restaurants/R001/menu`, {
      headers: headersA,
    });
    expect(menuRes.status).toBe(200);
    const menuData = await menuRes.json();
    expect(menuData.restaurant.id).toBe("R001");

    // Add D0001 to cart
    const addRes = await fetch(`${BASE_URL}/api/cart`, {
      method: "POST",
      headers: headersA,
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });
    expect(addRes.status).toBe(200);
    const addData = await addRes.json();
    expect(addData.cart.subtotal).toBe(343);

    // View cart
    const cartRes = await fetch(`${BASE_URL}/api/cart`, { headers: headersA });
    expect(cartRes.status).toBe(200);
    const cartData = await cartRes.json();
    expect(cartData.cart.items.length).toBe(1);

    // Preview order
    const previewRes = await fetch(`${BASE_URL}/api/orders/preview`, {
      method: "POST",
      headers: headersA,
    });
    expect(previewRes.status).toBe(200);
    const previewData = await previewRes.json();
    expect(typeof previewData.confirmation_id).toBe("string");

    // Place order
    const placeRes = await fetch(`${BASE_URL}/api/orders/place`, {
      method: "POST",
      headers: headersA,
      body: JSON.stringify({ confirmation_id: previewData.confirmation_id }),
    });
    expect(placeRes.status).toBe(201);
    const orderData = await placeRes.json();
    expect(orderData.status).toBe("PLACED");

    // Track order (User A succeeds, User B gets 403)
    const trackA = await fetch(`${BASE_URL}/api/orders/${orderData.order_id}`, {
      headers: headersA,
    });
    expect(trackA.status).toBe(200);

    const trackB = await fetch(`${BASE_URL}/api/orders/${orderData.order_id}`, {
      headers: headersB,
    });
    expect(trackB.status).toBe(403);

    // Cancel order (User B gets 403, User A succeeds)
    const cancelB = await fetch(`${BASE_URL}/api/orders/${orderData.order_id}/cancel`, {
      method: "POST",
      headers: headersB,
    });
    expect(cancelB.status).toBe(403);

    const cancelA = await fetch(`${BASE_URL}/api/orders/${orderData.order_id}/cancel`, {
      method: "POST",
      headers: headersA,
    });
    expect(cancelA.status).toBe(200);
    const cancelData = await cancelA.json();
    expect(cancelData.order.status).toBe("CANCELLED");
  });
});
