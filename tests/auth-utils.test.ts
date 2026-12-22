import { describe, it, expect } from "vitest";
import { normalizeCity, getCityCenter } from "@/lib/cities";
import { normalizeAllergens } from "@/lib/allergens";
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  generateMcpToken,
  hashMcpToken,
} from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

describe("City normalization", () => {
  it("normalizes canonical cities and common aliases", () => {
    expect(normalizeCity("Bengaluru")).toBe("Bengaluru");
    expect(normalizeCity("bangalore")).toBe("Bengaluru");
    expect(normalizeCity("Bombay")).toBe("Mumbai");
    expect(normalizeCity("New Delhi")).toBe("Delhi");
    expect(normalizeCity("Madras")).toBe("Chennai");
    expect(normalizeCity("  pune  ")).toBe("Pune");
    expect(normalizeCity("Hyderabad")).toBe("Hyderabad");
    expect(normalizeCity("Atlantis")).toBeNull();
  });

  it("returns city center coordinates", () => {
    const blr = getCityCenter("Bengaluru");
    expect(blr.lat).toBeGreaterThan(12);
    expect(blr.lng).toBeGreaterThan(77);
  });
});

describe("Allergen normalization", () => {
  it("normalizes synonyms and maps nuts to both peanut and tree_nut", () => {
    const res = normalizeAllergens(["peanuts", "groundnut", "milk", "lactose", "cashew", "wheat", "prawn"]);
    expect(res.unrecognized).toEqual([]);
    expect(res.normalized).toEqual(["dairy", "gluten", "peanut", "shellfish", "tree_nut"]);

    const nuts = normalizeAllergens(["nuts"]);
    expect(nuts.unrecognized).toEqual([]);
    expect(nuts.normalized).toEqual(["peanut", "tree_nut"]);
  });

  it("reports unrecognized allergens instead of silently dropping them", () => {
    const res = normalizeAllergens(["peanut", "unicorn_dust", "sesame"]);
    expect(res.normalized).toEqual(["peanut"]);
    expect(res.unrecognized).toEqual(["unicorn_dust", "sesame"]);
  });
});

describe("Auth helpers", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("supersecret123");
    expect(hash).not.toBe("supersecret123");
    expect(await verifyPassword("supersecret123", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("signs and verifies session tokens", () => {
    const token = signSessionToken("user-123");
    expect(verifySessionToken(token)).toBe("user-123");
    expect(verifySessionToken(token + "tampered")).toBeNull();
  });

  it("generates random MCP tokens and hashes them deterministically", () => {
    const t1 = generateMcpToken();
    const t2 = generateMcpToken();
    expect(t1).not.toBe(t2);
    expect(t1.startsWith("twg_")).toBe(true);
    expect(hashMcpToken(t1)).toBe(hashMcpToken(t1));
    expect(hashMcpToken(t1)).not.toBe(t1);
  });
});

describe("Rate limiter", () => {
  it("allows up to limit and blocks beyond limit", () => {
    const key = `test-key-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10000).allowed).toBe(false);
  });
});
