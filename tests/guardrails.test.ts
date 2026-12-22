import { describe, it, expect, afterEach } from "vitest";
import {
  assertDishSafeForUser,
  assertRestaurantAvailable,
  computeCartHash,
  isDishAllowedByDiet,
  mergeStrictAllergens,
  mergeStrictMaxTotal,
} from "@/domain/guardrails";
import { DomainError } from "@/domain/errors";
import { isWithinOpenHours } from "@/domain/clock";
import { computeEtaMinutes, haversineKm } from "@/domain/geo";
import { canCancelOrderStatus, computeOrderStatus } from "@/domain/order-status";

const originalEnforceOpenHours = process.env.ENFORCE_OPEN_HOURS;

afterEach(() => {
  if (originalEnforceOpenHours === undefined) {
    delete process.env.ENFORCE_OPEN_HOURS;
  } else {
    process.env.ENFORCE_OPEN_HOURS = originalEnforceOpenHours;
  }
});

describe("Diet guardrails", () => {
  const vegDish = { id: "D1", name: "Idli", vegType: "veg" as const, jainFriendly: true, allergens: [] };
  const vegNonJainDish = { id: "D2", name: "Masala Dosa", vegType: "veg" as const, jainFriendly: false, allergens: [] };
  const eggDish = { id: "D3", name: "Egg Roll", vegType: "egg" as const, jainFriendly: false, allergens: ["egg"] };
  const nonVegDish = { id: "D4", name: "Chicken Biryani", vegType: "nonveg" as const, jainFriendly: false, allergens: [] };

  it("enforces veg diet strictly", () => {
    expect(isDishAllowedByDiet(vegDish, "veg")).toBe(true);
    expect(isDishAllowedByDiet(vegNonJainDish, "veg")).toBe(true);
    expect(isDishAllowedByDiet(eggDish, "veg")).toBe(false);
    expect(isDishAllowedByDiet(nonVegDish, "veg")).toBe(false);
  });

  it("enforces eggetarian diet", () => {
    expect(isDishAllowedByDiet(vegDish, "eggetarian")).toBe(true);
    expect(isDishAllowedByDiet(eggDish, "eggetarian")).toBe(true);
    expect(isDishAllowedByDiet(nonVegDish, "eggetarian")).toBe(false);
  });

  it("enforces jain diet (veg AND jainFriendly)", () => {
    expect(isDishAllowedByDiet(vegDish, "jain")).toBe(true);
    expect(isDishAllowedByDiet(vegNonJainDish, "jain")).toBe(false);
    expect(isDishAllowedByDiet(eggDish, "jain")).toBe(false);
    expect(isDishAllowedByDiet(nonVegDish, "jain")).toBe(false);
  });

  it("throws DIET_VIOLATION on assertDishSafeForUser", () => {
    expect(() => assertDishSafeForUser(nonVegDish, "veg", [])).toThrow(DomainError);
    try {
      assertDishSafeForUser(nonVegDish, "veg", []);
    } catch (e) {
      expect((e as DomainError).code).toBe("DIET_VIOLATION");
    }
  });
});

describe("Allergen guardrails", () => {
  const peanutDish = { id: "D10", name: "Satay", vegType: "veg" as const, jainFriendly: false, allergens: ["peanut"] };
  const cashewDish = { id: "D11", name: "Kaju Curry", vegType: "veg" as const, jainFriendly: false, allergens: ["tree_nut"] };

  it("rejects peanut and tree_nut when user blocks 'nuts'", () => {
    const blocked = mergeStrictAllergens([], [], ["nuts"]);
    expect(blocked).toEqual(["peanut", "tree_nut"]);
    expect(() => assertDishSafeForUser(peanutDish, "veg", blocked)).toThrow(DomainError);
    expect(() => assertDishSafeForUser(cashewDish, "veg", blocked)).toThrow(DomainError);
  });

  it("never drops unrecognized allergens and never relaxes profile allergens", () => {
    expect(() => mergeStrictAllergens(["peanut"], [], ["mystery_spice"])).toThrow(DomainError);
    const stricter = mergeStrictAllergens(["peanut"], [], ["milk"]);
    expect(stricter).toEqual(["dairy", "peanut"]);
  });

  it("can only make maxTotal stricter", () => {
    expect(mergeStrictMaxTotal(500, 300)).toBe(300);
    expect(mergeStrictMaxTotal(300, 500)).toBe(300);
    expect(mergeStrictMaxTotal(null, 400)).toBe(400);
  });
});

describe("Open hours and closed restaurant guardrails", () => {
  it("handles standard and midnight-crossing open_hours in Asia/Kolkata", () => {
    // 14:30 IST = 09:00 UTC
    const afternoonIST = new Date("2026-01-15T09:00:00Z");
    // 01:00 IST = 19:30 UTC previous day
    const lateNightIST = new Date("2026-01-14T19:30:00Z");
    // 04:00 IST = 22:30 UTC previous day
    const earlyMorningIST = new Date("2026-01-14T22:30:00Z");

    expect(isWithinOpenHours("10:00-23:00", afternoonIST)).toBe(true);
    expect(isWithinOpenHours("10:00-23:00", lateNightIST)).toBe(false);

    expect(isWithinOpenHours("18:00-02:00", afternoonIST)).toBe(false);
    expect(isWithinOpenHours("18:00-02:00", lateNightIST)).toBe(true);
    expect(isWithinOpenHours("18:00-02:00", earlyMorningIST)).toBe(false);
  });

  it("always rejects is_open: false even when ENFORCE_OPEN_HOURS=false", () => {
    process.env.ENFORCE_OPEN_HOURS = "false";
    expect(() =>
      assertRestaurantAvailable(
        { id: "R013", name: "Closed Place", isOpen: false, openHours: "10:00-23:00" },
        new Date("2026-01-15T09:00:00Z")
      )
    ).toThrow(DomainError);
  });
});

describe("Geo, ETA, Cart Hash, and Order Lifecycle", () => {
  it("computes haversine distance and ETA", () => {
    const dist = haversineKm(12.9716, 77.5946, 13.04221, 77.61355);
    expect(dist).toBeGreaterThan(7);
    expect(dist).toBeLessThan(9);
    expect(computeEtaMinutes(10, dist)).toBeGreaterThan(20);
  });

  it("changes cart hash if items, quantities, prices, or address change", () => {
    const base = {
      userId: "u1",
      restaurantId: "R001",
      deliveryAddress: "MG Road",
      deliveryLat: 12.9716,
      deliveryLng: 77.5946,
      items: [{ dishId: "D0001", quantity: 1, price: 343 }],
    };
    const h1 = computeCartHash(base);
    const h2 = computeCartHash({ ...base, items: [{ dishId: "D0001", quantity: 2, price: 343 }] });
    const h3 = computeCartHash({ ...base, deliveryAddress: "221B Baker Street" });
    expect(h1).not.toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it("derives order status from timestamps and enforces cancel window", () => {
    const placedAt = new Date("2026-01-15T10:00:00Z");
    expect(computeOrderStatus(placedAt, null, 25, new Date("2026-01-15T10:00:10Z"))).toBe("PLACED");
    expect(computeOrderStatus(placedAt, null, 25, new Date("2026-01-15T10:01:00Z"))).toBe("ACCEPTED");
    expect(computeOrderStatus(placedAt, null, 25, new Date("2026-01-15T10:02:00Z"))).toBe("PREPARING");
    expect(computeOrderStatus(placedAt, null, 25, new Date("2026-01-15T10:05:00Z"))).toBe("OUT_FOR_DELIVERY");
    expect(computeOrderStatus(placedAt, null, 25, new Date("2026-01-15T10:30:00Z"))).toBe("DELIVERED");
    expect(computeOrderStatus(placedAt, new Date("2026-01-15T10:00:20Z"), 25, new Date("2026-01-15T10:30:00Z"))).toBe("CANCELLED");

    expect(canCancelOrderStatus("PLACED")).toBe(true);
    expect(canCancelOrderStatus("ACCEPTED")).toBe(true);
    expect(canCancelOrderStatus("PREPARING")).toBe(false);
    expect(canCancelOrderStatus("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrderStatus("DELIVERED")).toBe(false);
    expect(canCancelOrderStatus("CANCELLED")).toBe(false);
  });
});
