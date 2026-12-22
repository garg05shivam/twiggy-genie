import { and, desc, eq, ilike, inArray, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orders,
  restaurants,
  type OrderItemSnapshot,
  type VegType,
} from "@/db/schema";
import { normalizeAllergens } from "@/lib/allergens";
import { normalizeCity } from "@/lib/cities";
import { defaultClock, isWithinOpenHours, shouldEnforceOpenHours, type ClockFn } from "./clock";
import { DomainError } from "./errors";
import { computeEtaMinutes, computeTravelMinutes, haversineKm } from "./geo";
import {
  assertDishSafeForUser,
  assertRestaurantAvailable,
  computeCartHash,
  CONFIRMATION_TTL_MS,
  generateConfirmationId,
  HIGH_VALUE_THRESHOLD,
  isDishAllowedByDiet,
  MAX_ITEM_QUANTITY,
  mergeStrictAllergens,
  mergeStrictMaxTotal,
} from "./guardrails";
import { canCancelOrderStatus, computeOrderStatus, type OrderStatus } from "./order-status";

export interface DomainUser {
  id: string;
  city: string;
  addressLabel: string;
  lat: number;
  lng: number;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number | null;
}

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  query?: string;
  veg?: VegType | "jain";
  max_price?: number;
  min_rating?: number;
  max_spice_level?: number;
  max_eta_minutes?: number;
  exclude_allergens?: string[];
  include_closed?: boolean;
  limit?: number;
}

export async function searchRestaurants(
  user: DomainUser,
  input: SearchRestaurantsInput,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  let targetCity = user.city;
  if (input.city) {
    const normalized = normalizeCity(input.city);
    if (!normalized) {
      throw new DomainError(
        "INVALID_CITY",
        `Unsupported city '${input.city}'. Supported cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.`
      );
    }
    targetCity = normalized;
  }

  const blockedAllergens = mergeStrictAllergens(
    user.allergens,
    [],
    input.exclude_allergens
  );

  const restaurantConditions = [eq(restaurants.city, targetCity)];
  if (input.cuisine) {
    restaurantConditions.push(ilike(restaurants.cuisine, `%${input.cuisine.trim()}%`));
  }
  if (input.min_rating !== undefined) {
    restaurantConditions.push(lte(restaurants.rating, 5)); // filtered below with >=
  }

  // Explicitly omit `description` to enforce prompt-injection guardrail
  const cityRestaurants = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(and(...restaurantConditions));

  const queryLower = input.query?.trim().toLowerCase() ?? "";

  const filteredRestaurants = cityRestaurants.filter((r) => {
    const openNow =
      r.isOpen && (!shouldEnforceOpenHours() || isWithinOpenHours(r.openHours, now));
    if (!input.include_closed && !openNow) return false;
    if (input.min_rating !== undefined && r.rating < input.min_rating) return false;
    return true;
  });

  if (filteredRestaurants.length === 0) {
    return {
      city: targetCity,
      restaurants: [],
      total_restaurants: 0,
    };
  }

  // Fetch dishes only for candidate restaurants (cuts Neon payload by ~6x)
  const candidateIds = filteredRestaurants.map((r) => r.id);
  const dishConditions = [inArray(dishes.restaurantId, candidateIds)];
  if (input.max_price !== undefined) {
    dishConditions.push(lte(dishes.price, input.max_price));
  }
  if (input.max_spice_level !== undefined) {
    dishConditions.push(lte(dishes.spiceLevel, input.max_spice_level));
  }

  const allDishes = await db
    .select()
    .from(dishes)
    .where(and(...dishConditions));

  const dishesByRestaurant = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }

  const results = [];
  for (const r of filteredRestaurants) {
    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const travelMinutes = computeTravelMinutes(distanceKm);
    const isOpenNow =
      r.isOpen && (!shouldEnforceOpenHours() || isWithinOpenHours(r.openHours, now));

    const queryTokens = queryLower.split(/\s+/).filter(Boolean);
    const rNameMatch =
      queryLower !== "" &&
      (r.name.toLowerCase().includes(queryLower) ||
        r.cuisine.toLowerCase().includes(queryLower));

    const candidateDishes = dishesByRestaurant.get(r.id) ?? [];
    const safeMatchingDishes = candidateDishes
      .filter((d) => {
        if (!isDishAllowedByDiet(d, user.diet)) return false;
        if (input.veg === "veg" && d.vegType !== "veg") return false;
        if (input.veg === "jain" && (!d.jainFriendly || d.vegType !== "veg")) return false;
        if (input.veg === "egg" && d.vegType !== "egg") return false;
        if (input.veg === "nonveg" && d.vegType !== "nonveg") return false;

        const blockedSet = new Set<string>(blockedAllergens);
        if (d.allergens.some((a) => blockedSet.has(a.toLowerCase()))) return false;

        const eta = d.prepMinutes + travelMinutes;
        if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes) {
          return false;
        }

        if (queryLower !== "" && !rNameMatch) {
          const dLower = d.name.toLowerCase();
          if (!dLower.includes(queryLower) && !queryTokens.every((tok) => dLower.includes(tok))) {
            return false;
          }
        }
        return true;
      })
      .map((d) => ({
        id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: d.prepMinutes + travelMinutes,
        rating: d.rating,
      }))
      .sort((a, b) => b.rating - a.rating);

    if (safeMatchingDishes.length === 0) continue;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      open_hours: r.openHours,
      is_open: r.isOpen,
      is_open_now: isOpenNow,
      price_band: r.priceBand,
      distance_km: Number(distanceKm.toFixed(2)),
      travel_minutes: travelMinutes,
      matching_dishes: safeMatchingDishes.slice(0, 6),
    });
  }

  results.sort((a, b) => b.rating - a.rating);
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 30);

  return {
    city: targetCity,
    restaurants: results.slice(0, limit),
    total_restaurants: results.length,
  };
}

export interface GetMenuInput {
  restaurant_id: string;
  exclude_allergens?: string[];
}

export async function getMenu(
  user: DomainUser,
  input: GetMenuInput,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id))
    .limit(1);

  if (!restaurant) {
    throw new DomainError(
      "NOT_FOUND",
      `Restaurant '${input.restaurant_id}' was not found.`
    );
  }

  const blockedAllergens = mergeStrictAllergens(
    user.allergens,
    [],
    input.exclude_allergens
  );
  const blockedSet = new Set<string>(blockedAllergens);

  const menuDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const travelMinutes = computeTravelMinutes(distanceKm);
  const isOpenNow =
    restaurant.isOpen &&
    (!shouldEnforceOpenHours() || isWithinOpenHours(restaurant.openHours, now));

  const safeDishes = [];
  let filteredOutCount = 0;

  for (const d of menuDishes) {
    const dietOk = isDishAllowedByDiet(d, user.diet);
    const allergenOk = !d.allergens.some((a) => blockedSet.has(a.toLowerCase()));
    if (!dietOk || !allergenOk) {
      filteredOutCount += 1;
      continue;
    }
    safeDishes.push({
      id: d.id,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      eta_minutes: d.prepMinutes + travelMinutes,
      rating: d.rating,
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      is_open_now: isOpenNow,
      price_band: restaurant.priceBand,
      distance_km: Number(distanceKm.toFixed(2)),
      travel_minutes: travelMinutes,
    },
    dishes: safeDishes,
    filtered_out_count: filteredOutCount,
  };
}

async function getOrCreateCart(userId: string) {
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({
      userId,
      restaurantId: null,
      excludeAllergens: [],
      maxTotal: null,
    })
    .returning();
  return created;
}

export async function viewCart(user: DomainUser, clock: ClockFn = defaultClock) {
  const now = clock();
  const cart = await getOrCreateCart(user.id);

  const items = await db
    .select({
      cartItemId: cartItems.id,
      quantity: cartItems.quantity,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (items.length === 0 || !cart.restaurantId) {
    return {
      cart_id: cart.id,
      restaurant: null,
      items: [],
      subtotal: 0,
      eta_minutes: null,
      effective_allergens: mergeStrictAllergens(user.allergens, cart.excludeAllergens),
      max_total: cart.maxTotal,
      default_budget: user.defaultBudget,
      delivery_address: user.addressLabel,
    };
  }

  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      rating: restaurants.rating,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
      priceBand: restaurants.priceBand,
    })
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const distanceKm = restaurant
    ? haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng)
    : 0;
  const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
  const etaMinutes = restaurant ? computeEtaMinutes(maxPrep, distanceKm) : null;
  const subtotal = items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  return {
    cart_id: cart.id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          is_open: restaurant.isOpen,
          is_open_now:
            restaurant.isOpen &&
            (!shouldEnforceOpenHours() || isWithinOpenHours(restaurant.openHours, now)),
          open_hours: restaurant.openHours,
          distance_km: Number(distanceKm.toFixed(2)),
        }
      : null,
    items: items.map((i) => ({
      dish_id: i.dish.id,
      name: i.dish.name,
      quantity: i.quantity,
      unit_price: i.dish.price,
      line_total: i.dish.price * i.quantity,
      veg_type: i.dish.vegType,
      jain_friendly: i.dish.jainFriendly,
      spice_level: i.dish.spiceLevel,
      allergens: i.dish.allergens,
      prep_minutes: i.dish.prepMinutes,
    })),
    subtotal,
    eta_minutes: etaMinutes,
    effective_allergens: mergeStrictAllergens(user.allergens, cart.excludeAllergens),
    max_total: cart.maxTotal,
    default_budget: user.defaultBudget,
    delivery_address: user.addressLabel,
  };
}

export interface AddToCartInput {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set" | "remove";
  replace_cart?: boolean;
  exclude_allergens?: string[];
  max_total?: number;
}

export async function addToCart(
  user: DomainUser,
  input: AddToCartInput,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  const mode = input.mode ?? "add";
  const quantity = input.quantity ?? (mode === "remove" ? 0 : 1);

  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_ITEM_QUANTITY) {
    throw new DomainError(
      "INVALID_QUANTITY",
      `Quantity must be an integer between 0 and ${MAX_ITEM_QUANTITY}.`,
      { quantity }
    );
  }
  if (mode === "add" && quantity === 0) {
    throw new DomainError(
      "INVALID_QUANTITY",
      "Quantity must be at least 1 when adding to cart. Use mode='remove' or mode='set' with quantity=0 to remove an item.",
      { quantity }
    );
  }

  const cart = await getOrCreateCart(user.id);
  const nextAllergens = mergeStrictAllergens(
    user.allergens,
    cart.excludeAllergens,
    input.exclude_allergens
  );
  const nextMaxTotal = mergeStrictMaxTotal(cart.maxTotal, input.max_total);

  // Handle item removal
  if (mode === "remove" || quantity === 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, input.dish_id)));

    const remaining = await db
      .select()
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    await db
      .update(carts)
      .set({
        restaurantId: remaining.length === 0 ? null : cart.restaurantId,
        excludeAllergens: remaining.length === 0 ? [] : nextAllergens,
        maxTotal: remaining.length === 0 ? null : nextMaxTotal,
        updatedAt: now,
      })
      .where(eq(carts.id, cart.id));

    return viewCart(user, clock);
  }

  // Fetch dish & restaurant
  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, input.dish_id))
    .limit(1);

  if (!dish) {
    throw new DomainError("NOT_FOUND", `Dish '${input.dish_id}' was not found.`);
  }

  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      isOpen: restaurants.isOpen,
      openHours: restaurants.openHours,
    })
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new DomainError("NOT_FOUND", `Restaurant '${dish.restaurantId}' was not found.`);
  }

  // Guardrails: restaurant open/hours, diet, allergens
  assertRestaurantAvailable(restaurant, now);
  assertDishSafeForUser(dish, user.diet, nextAllergens);

  // Single-restaurant cart invariant
  const existingItems = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id));

  if (
    existingItems.length > 0 &&
    cart.restaurantId &&
    cart.restaurantId !== restaurant.id
  ) {
    if (!input.replace_cart) {
      throw new DomainError(
        "DIFFERENT_RESTAURANT",
        `Your cart already contains items from restaurant ${cart.restaurantId}. Pass replace_cart: true to clear the existing cart and add from ${restaurant.name} (${restaurant.id}).`,
        {
          currentRestaurantId: cart.restaurantId,
          newRestaurantId: restaurant.id,
        }
      );
    }
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }

  const existingItem = existingItems.find((i) => i.dishId === dish.id);
  const finalQty =
    mode === "set"
      ? quantity
      : (existingItem && cart.restaurantId === restaurant.id ? existingItem.quantity : 0) +
        quantity;

  if (finalQty > MAX_ITEM_QUANTITY) {
    throw new DomainError(
      "INVALID_QUANTITY",
      `Total quantity for "${dish.name}" cannot exceed ${MAX_ITEM_QUANTITY}.`,
      { quantity: finalQty }
    );
  }

  if (existingItem && cart.restaurantId === restaurant.id) {
    await db
      .update(cartItems)
      .set({ quantity: finalQty })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: dish.id,
      quantity: finalQty,
    });
  }

  // Store only chat-level exclude_allergens on cart (stricter than profile)
  const chatOnlyAllergens = normalizeAllergens(
    nextAllergens.filter((a) => !user.allergens.includes(a))
  ).normalized;

  await db
    .update(carts)
    .set({
      restaurantId: restaurant.id,
      excludeAllergens: chatOnlyAllergens,
      maxTotal: nextMaxTotal,
      updatedAt: now,
    })
    .where(eq(carts.id, cart.id));

  return viewCart(user, clock);
}

export async function previewOrder(user: DomainUser, clock: ClockFn = defaultClock) {
  const now = clock();
  const cart = await getOrCreateCart(user.id);

  const items = await db
    .select({
      quantity: cartItems.quantity,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (items.length === 0 || !cart.restaurantId) {
    throw new DomainError(
      "EMPTY_CART",
      "Your cart is empty. Add at least one dish before previewing an order."
    );
  }

  const [restaurant] = await db
    .select({
      id: restaurants.id,
      name: restaurants.name,
      city: restaurants.city,
      cuisine: restaurants.cuisine,
      lat: restaurants.lat,
      lng: restaurants.lng,
      openHours: restaurants.openHours,
      isOpen: restaurants.isOpen,
    })
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  if (!restaurant) {
    throw new DomainError("NOT_FOUND", "Cart restaurant no longer exists.");
  }

  assertRestaurantAvailable(restaurant, now);

  const effectiveAllergens = mergeStrictAllergens(user.allergens, cart.excludeAllergens);
  for (const item of items) {
    assertDishSafeForUser(item.dish, user.diet, effectiveAllergens);
  }

  const totalAmount = items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  if (cart.maxTotal !== null && totalAmount > cart.maxTotal) {
    throw new DomainError(
      "BUDGET_EXCEEDED",
      `Cart total ₹${totalAmount} exceeds your stated budget limit of ₹${cart.maxTotal}.`,
      { totalAmount, maxTotal: cart.maxTotal }
    );
  }

  const exceedsDefaultBudget =
    user.defaultBudget !== null && totalAmount > user.defaultBudget;
  const requiresExtraConfirmation = totalAmount > HIGH_VALUE_THRESHOLD;

  const warnings: string[] = [];
  if (exceedsDefaultBudget && user.defaultBudget !== null) {
    warnings.push(
      `Total ₹${totalAmount} exceeds your profile's default budget of ₹${user.defaultBudget}.`
    );
  }
  if (requiresExtraConfirmation) {
    warnings.push(
      `High-value order (> ₹${HIGH_VALUE_THRESHOLD}): requires explicit extra confirmation from the user.`
    );
  }

  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
  const etaMinutes = computeEtaMinutes(maxPrep, distanceKm);

  const cartHash = computeCartHash({
    userId: user.id,
    restaurantId: restaurant.id,
    deliveryAddress: user.addressLabel,
    deliveryLat: user.lat,
    deliveryLng: user.lng,
    items: items.map((i) => ({
      dishId: i.dish.id,
      quantity: i.quantity,
      price: i.dish.price,
    })),
  });

  const confirmationId = generateConfirmationId();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    cartId: cart.id,
    restaurantId: restaurant.id,
    cartHash,
    totalAmount,
    requiresExtraConfirmation,
    expiresAt,
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
    },
    items: items.map((i) => ({
      dish_id: i.dish.id,
      name: i.dish.name,
      quantity: i.quantity,
      unit_price: i.dish.price,
      line_total: i.dish.price * i.quantity,
    })),
    total_amount: totalAmount,
    eta_minutes: etaMinutes,
    delivery_address: user.addressLabel,
    requires_extra_confirmation: requiresExtraConfirmation,
    exceeds_default_budget: exceedsDefaultBudget,
    default_budget: user.defaultBudget,
    max_total: cart.maxTotal,
    warnings,
  };
}

export interface PlaceOrderInput {
  confirmation_id: string;
  acknowledge_high_value?: boolean;
}

export async function placeOrder(
  user: DomainUser,
  input: PlaceOrderInput,
  clock: ClockFn = defaultClock
) {
  const now = clock();

  return db.transaction(async (tx) => {
    const [existingConf] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, input.confirmation_id))
      .limit(1);

    if (!existingConf) {
      throw new DomainError(
        "CONFIRMATION_NOT_FOUND",
        "Invalid confirmation_id. Call preview_order first to get a valid confirmation_id."
      );
    }

    if (existingConf.userId !== user.id) {
      throw new DomainError(
        "FORBIDDEN",
        "This confirmation_id belongs to another user."
      );
    }

    if (existingConf.consumedAt !== null) {
      throw new DomainError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used."
      );
    }

    if (existingConf.expiresAt.getTime() <= now.getTime()) {
      throw new DomainError(
        "CONFIRMATION_EXPIRED",
        "This confirmation_id has expired. Please call preview_order again."
      );
    }

    if (existingConf.requiresExtraConfirmation && !input.acknowledge_high_value) {
      throw new DomainError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Order total ₹${existingConf.totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm this high-value order again, then call place_order with acknowledge_high_value: true.`,
        { totalAmount: existingConf.totalAmount, threshold: HIGH_VALUE_THRESHOLD }
      );
    }

    // Atomically consume confirmation_id so parallel calls cannot create two orders
    const [consumed] = await tx
      .update(orderConfirmations)
      .set({ consumedAt: now })
      .where(
        and(
          eq(orderConfirmations.id, input.confirmation_id),
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.consumedAt)
        )
      )
      .returning();

    if (!consumed) {
      throw new DomainError(
        "CONFIRMATION_ALREADY_USED",
        "This confirmation_id has already been used."
      );
    }

    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .limit(1);

    if (!cart || !cart.restaurantId) {
      throw new DomainError("EMPTY_CART", "Cart is empty.");
    }

    const items = await tx
      .select({
        quantity: cartItems.quantity,
        dish: dishes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (items.length === 0) {
      throw new DomainError("EMPTY_CART", "Cart is empty.");
    }

    const [restaurant] = await tx
      .select({
        id: restaurants.id,
        name: restaurants.name,
        lat: restaurants.lat,
        lng: restaurants.lng,
        openHours: restaurants.openHours,
        isOpen: restaurants.isOpen,
      })
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);

    if (!restaurant) {
      throw new DomainError("NOT_FOUND", "Restaurant not found.");
    }

    // Re-check all guardrails at order placement time
    assertRestaurantAvailable(restaurant, now);

    const effectiveAllergens = mergeStrictAllergens(user.allergens, cart.excludeAllergens);
    for (const item of items) {
      assertDishSafeForUser(item.dish, user.diet, effectiveAllergens);
    }

    const totalAmount = items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);
    if (cart.maxTotal !== null && totalAmount > cart.maxTotal) {
      throw new DomainError(
        "BUDGET_EXCEEDED",
        `Cart total ₹${totalAmount} exceeds your stated budget limit of ₹${cart.maxTotal}.`
      );
    }

    const currentHash = computeCartHash({
      userId: user.id,
      restaurantId: restaurant.id,
      deliveryAddress: user.addressLabel,
      deliveryLat: user.lat,
      deliveryLng: user.lng,
      items: items.map((i) => ({
        dishId: i.dish.id,
        quantity: i.quantity,
        price: i.dish.price,
      })),
    });

    if (currentHash !== consumed.cartHash) {
      throw new DomainError(
        "CONFIRMATION_MISMATCH",
        "Your cart or delivery address changed after preview_order. Please call preview_order again."
      );
    }

    const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
    const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
    const etaMinutes = computeEtaMinutes(maxPrep, distanceKm);

    const snapshot: OrderItemSnapshot[] = items.map((i) => ({
      dishId: i.dish.id,
      name: i.dish.name,
      price: i.dish.price,
      quantity: i.quantity,
      prepMinutes: i.dish.prepMinutes,
      vegType: i.dish.vegType,
      jainFriendly: i.dish.jainFriendly,
      allergens: i.dish.allergens,
    }));

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        userId: user.id,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        deliveryAddress: user.addressLabel,
        deliveryLat: user.lat,
        deliveryLng: user.lng,
        totalAmount,
        etaMinutes,
        placedAt: now,
        itemsSnapshot: snapshot,
      })
      .returning();

    // Clear cart
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({
        restaurantId: null,
        excludeAllergens: [],
        maxTotal: null,
        updatedAt: now,
      })
      .where(eq(carts.id, cart.id));

    return {
      order_id: createdOrder.id,
      status: "PLACED" as OrderStatus,
      restaurant_id: createdOrder.restaurantId,
      restaurant_name: createdOrder.restaurantName,
      items: createdOrder.itemsSnapshot,
      total_amount: createdOrder.totalAmount,
      eta_minutes: createdOrder.etaMinutes,
      delivery_address: createdOrder.deliveryAddress,
      placed_at: createdOrder.placedAt.toISOString(),
    };
  });
}

export async function trackOrder(
  user: DomainUser,
  orderId: string,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) {
    throw new DomainError("NOT_FOUND", `Order '${orderId}' was not found.`);
  }
  if (order.userId !== user.id) {
    throw new DomainError("FORBIDDEN", "You do not have access to this order.");
  }

  const status = computeOrderStatus(
    order.placedAt,
    order.cancelledAt,
    order.etaMinutes,
    now
  );

  return {
    order_id: order.id,
    status,
    can_cancel: canCancelOrderStatus(status),
    restaurant_id: order.restaurantId,
    restaurant_name: order.restaurantName,
    items: order.itemsSnapshot,
    total_amount: order.totalAmount,
    eta_minutes: order.etaMinutes,
    delivery_address: order.deliveryAddress,
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt ? order.cancelledAt.toISOString() : null,
  };
}

export async function cancelOrder(
  user: DomainUser,
  orderId: string,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);

  if (!order) {
    throw new DomainError("NOT_FOUND", `Order '${orderId}' was not found.`);
  }
  if (order.userId !== user.id) {
    throw new DomainError("FORBIDDEN", "You do not have access to this order.");
  }

  const currentStatus = computeOrderStatus(
    order.placedAt,
    order.cancelledAt,
    order.etaMinutes,
    now
  );

  if (!canCancelOrderStatus(currentStatus)) {
    throw new DomainError(
      "CANNOT_CANCEL_ORDER",
      `Order '${orderId}' cannot be cancelled because its status is already ${currentStatus}. Cancellation is only allowed before PREPARING.`,
      { orderId, status: currentStatus }
    );
  }

  const [updated] = await db
    .update(orders)
    .set({ cancelledAt: now })
    .where(eq(orders.id, order.id))
    .returning();

  return {
    order_id: updated.id,
    status: "CANCELLED" as OrderStatus,
    restaurant_id: updated.restaurantId,
    restaurant_name: updated.restaurantName,
    total_amount: updated.totalAmount,
    cancelled_at: updated.cancelledAt?.toISOString() ?? now.toISOString(),
  };
}

export async function listUserOrders(
  user: DomainUser,
  limit = 20,
  clock: ClockFn = defaultClock
) {
  const now = clock();
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(limit);

  return rows.map((order) => {
    const status = computeOrderStatus(
      order.placedAt,
      order.cancelledAt,
      order.etaMinutes,
      now
    );
    return {
      order_id: order.id,
      status,
      can_cancel: canCancelOrderStatus(status),
      restaurant_id: order.restaurantId,
      restaurant_name: order.restaurantName,
      items: order.itemsSnapshot,
      total_amount: order.totalAmount,
      eta_minutes: order.etaMinutes,
      delivery_address: order.deliveryAddress,
      placed_at: order.placedAt.toISOString(),
      cancelled_at: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    };
  });
}

export async function getPreferenceMemory(user: DomainUser) {
  const recentOrders = await db
    .select()
    .from(orders)
    .where(and(eq(orders.userId, user.id), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt))
    .limit(15);

  if (recentOrders.length === 0) {
    return { has_history: false, usual_by_restaurant: [] };
  }

  const byRestaurant = new Map<
    string,
    {
      restaurant_id: string;
      restaurant_name: string;
      order_count: number;
      last_ordered_at: string;
      last_items: Array<{ dish_id: string; name: string; quantity: number }>;
    }
  >();

  for (const o of recentOrders) {
    const existing = byRestaurant.get(o.restaurantId);
    if (!existing) {
      byRestaurant.set(o.restaurantId, {
        restaurant_id: o.restaurantId,
        restaurant_name: o.restaurantName,
        order_count: 1,
        last_ordered_at: o.placedAt.toISOString(),
        last_items: o.itemsSnapshot.map((i) => ({
          dish_id: i.dishId,
          name: i.name,
          quantity: i.quantity,
        })),
      });
    } else {
      existing.order_count += 1;
    }
  }

  return {
    has_history: true,
    usual_by_restaurant: Array.from(byRestaurant.values()),
  };
}

export function formatDomainError(err: unknown): {
  code: string;
  message: string;
  details?: Record<string, unknown>;
} {
  if (err instanceof DomainError) {
    return {
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }
  const msg = err instanceof Error ? err.message : "Unknown internal error";
  return { code: "INTERNAL_ERROR", message: msg };
}
