import crypto from "node:crypto";
import type { DietType, VegType } from "@/db/schema";
import { normalizeAllergens, type CanonicalAllergen } from "@/lib/allergens";
import { DomainError } from "./errors";
import { isWithinOpenHours, shouldEnforceOpenHours } from "./clock";

export const HIGH_VALUE_THRESHOLD = 2000;
export const MAX_ITEM_QUANTITY = 50;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;

export interface DishSafetyInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
}

export interface RestaurantAvailabilityInput {
  id: string;
  name: string;
  isOpen: boolean;
  openHours: string;
}

export function isDishAllowedByDiet(dish: DishSafetyInput, diet: DietType): boolean {
  switch (diet) {
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "nonveg":
      return true;
  }
}

export function getConflictingAllergens(
  dishAllergens: string[],
  blockedAllergens: string[]
): string[] {
  if (blockedAllergens.length === 0 || dishAllergens.length === 0) return [];
  const blockedSet = new Set(blockedAllergens.map((a) => a.toLowerCase()));
  return dishAllergens.filter((a) => blockedSet.has(a.toLowerCase()));
}

export function assertDishSafeForUser(
  dish: DishSafetyInput,
  diet: DietType,
  blockedAllergens: string[]
): void {
  if (!isDishAllowedByDiet(dish, diet)) {
    throw new DomainError(
      "DIET_VIOLATION",
      `Dish "${dish.name}" (${dish.vegType}${dish.jainFriendly ? ", jain-friendly" : ""}) is not allowed for your ${diet} diet.`,
      { dishId: dish.id, dishName: dish.name, vegType: dish.vegType, jainFriendly: dish.jainFriendly, diet }
    );
  }

  const conflicts = getConflictingAllergens(dish.allergens, blockedAllergens);
  if (conflicts.length > 0) {
    throw new DomainError(
      "ALLERGEN_CONFLICT",
      `Dish "${dish.name}" contains allergen(s) you must avoid: ${conflicts.join(", ")}.`,
      { dishId: dish.id, dishName: dish.name, conflictingAllergens: conflicts }
    );
  }
}

export function assertRestaurantAvailable(
  restaurant: RestaurantAvailabilityInput,
  now: Date
): void {
  if (!restaurant.isOpen) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `Restaurant "${restaurant.name}" (${restaurant.id}) is currently closed.`,
      { restaurantId: restaurant.id, restaurantName: restaurant.name }
    );
  }

  if (shouldEnforceOpenHours() && !isWithinOpenHours(restaurant.openHours, now)) {
    throw new DomainError(
      "OUTSIDE_OPEN_HOURS",
      `Restaurant "${restaurant.name}" (${restaurant.id}) is outside open hours (${restaurant.openHours} IST).`,
      { restaurantId: restaurant.id, openHours: restaurant.openHours }
    );
  }
}

export function mergeStrictAllergens(
  profileAllergens: string[],
  cartExcludeAllergens: string[],
  newExcludeAllergens?: string[]
): CanonicalAllergen[] {
  const combined = new Set<string>([
    ...profileAllergens,
    ...cartExcludeAllergens,
  ]);

  if (newExcludeAllergens && newExcludeAllergens.length > 0) {
    const { normalized, unrecognized } = normalizeAllergens(newExcludeAllergens);
    if (unrecognized.length > 0) {
      throw new DomainError(
        "UNRECOGNIZED_ALLERGEN",
        `Unrecognized allergen(s): ${unrecognized.join(", ")}. Supported: dairy, gluten, soy, peanut, tree_nut, egg, shellfish (and synonyms like nuts, peanuts, milk, lactose, cashew, wheat, prawn).`,
        { unrecognized }
      );
    }
    for (const item of normalized) {
      combined.add(item);
    }
  }

  const { normalized } = normalizeAllergens(Array.from(combined));
  return normalized;
}

export function mergeStrictMaxTotal(
  existingMaxTotal: number | null,
  newMaxTotal?: number | null
): number | null {
  if (newMaxTotal === undefined || newMaxTotal === null) {
    return existingMaxTotal;
  }
  if (existingMaxTotal === null) {
    return newMaxTotal;
  }
  // Can only make rules stricter, never relax
  return Math.min(existingMaxTotal, newMaxTotal);
}

export interface CartHashInput {
  userId: string;
  restaurantId: string;
  deliveryAddress: string;
  deliveryLat: number;
  deliveryLng: number;
  items: Array<{
    dishId: string;
    quantity: number;
    price: number;
  }>;
}

export function computeCartHash(input: CartHashInput): string {
  const canonical = {
    userId: input.userId,
    restaurantId: input.restaurantId,
    deliveryAddress: input.deliveryAddress,
    deliveryLat: Number(input.deliveryLat.toFixed(6)),
    deliveryLng: Number(input.deliveryLng.toFixed(6)),
    items: [...input.items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, price: i.price })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function generateConfirmationId(): string {
  return `conf_${crypto.randomBytes(16).toString("hex")}`;
}
