import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addToCart,
  cancelOrder,
  formatDomainError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
  type DomainUser,
} from "@/domain/service";
import type { ClockFn } from "@/domain/clock";

function okResult<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function errResult(err: unknown) {
  const formatted = formatDomainError(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: formatted }, null, 2) }],
  };
}

const dishSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
});

const restaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  is_open_now: z.boolean(),
  price_band: z.number(),
  distance_km: z.number(),
  travel_minutes: z.number(),
});

const cartViewSchema = z.object({
  cart_id: z.string(),
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
      is_open_now: z.boolean(),
      open_hours: z.string(),
      distance_km: z.number(),
    })
    .nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      veg_type: z.enum(["veg", "egg", "nonveg"]),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      prep_minutes: z.number(),
    })
  ),
  subtotal: z.number(),
  eta_minutes: z.number().nullable(),
  effective_allergens: z.array(z.string()),
  max_total: z.number().nullable(),
  default_budget: z.number().nullable(),
  delivery_address: z.string(),
});

export function createTwiggyMcpServer(user: DomainUser, clock?: ClockFn): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search open restaurants and safe dishes for the user. Defaults to the user's city and automatically filters out dishes that violate the user's diet or allergens.",
      inputSchema: {
        city: z.string().optional().describe("City name or alias (e.g. Bengaluru, Bangalore, Mumbai, Bombay, Delhi, New Delhi, Hyderabad, Chennai, Madras, Pune). Defaults to user's city."),
        cuisine: z.string().optional().describe("Filter by cuisine (e.g. South Indian, Chinese, Biryani, Street Food, Healthy, Desserts, North Indian, Seafood)."),
        query: z.string().optional().describe("Text query matching restaurant name, cuisine, or dish name."),
        veg: z.enum(["veg", "jain", "egg", "nonveg"]).optional().describe("Additional veg filter (never relaxes user's profile diet)."),
        max_price: z.number().positive().optional().describe("Maximum dish price in rupees."),
        min_rating: z.number().min(0).max(5).optional().describe("Minimum restaurant rating (0 to 5)."),
        max_spice_level: z.number().int().min(1).max(5).optional().describe("Maximum dish spice level (1 to 5)."),
        max_eta_minutes: z.number().positive().optional().describe("Maximum estimated delivery time in minutes."),
        exclude_allergens: z.array(z.string()).optional().describe("Extra allergens to exclude (e.g. peanut, nuts, milk, wheat, prawn)."),
        limit: z.number().int().min(1).max(30).optional().describe("Maximum restaurants to return (default 10)."),
      },
      outputSchema: {
        city: z.string(),
        restaurants: z.array(
          restaurantSummarySchema.extend({
            matching_dishes: z.array(dishSummarySchema),
          })
        ),
        total_restaurants: z.number(),
      },
    },
    async (args) => {
      try {
        const res = await searchRestaurants(user, args, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "get_menu",
    {
      description:
        "Get the safe menu for a specific restaurant by restaurant_id (e.g. R001). Automatically filters out dishes incompatible with the user's diet or allergens.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Restaurant ID, e.g. R001."),
        exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude."),
      },
      outputSchema: {
        restaurant: restaurantSummarySchema,
        dishes: z.array(dishSummarySchema),
        filtered_out_count: z.number(),
      },
    },
    async (args) => {
      try {
        const res = await getMenu(user, args, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add, update quantity, or remove a dish in the user's cart. Enforces diet, allergens, open hours, and single-restaurant cart rules. Also records any chat-level exclude_allergens or max_total.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Dish ID, e.g. D0001."),
        quantity: z.number().int().min(0).max(50).optional().describe("Quantity (1-50, or 0 to remove). Defaults to 1."),
        mode: z.enum(["add", "set", "remove"]).optional().describe("'add' increments quantity, 'set' sets exact quantity, 'remove' removes the dish."),
        replace_cart: z.boolean().optional().describe("Set true to clear existing cart if adding from a different restaurant."),
        exclude_allergens: z.array(z.string()).optional().describe("Additional allergens stated in chat (can only make rules stricter)."),
        max_total: z.number().int().positive().optional().describe("Hard budget cap in rupees stated by the user in chat."),
      },
      outputSchema: cartViewSchema.shape,
    },
    async (args) => {
      try {
        const res = await addToCart(user, args, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the user's current cart, items, subtotal, ETA, and active budget/allergen constraints.",
      inputSchema: {},
      outputSchema: cartViewSchema.shape,
    },
    async () => {
      try {
        const res = await viewCart(user, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Validate the cart and generate a single-use, 5-minute confirmation_id bound to the cart contents, prices, restaurant, and delivery address. Must be called before place_order.",
      inputSchema: {},
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
        }),
        items: z.array(
          z.object({
            dish_id: z.string(),
            name: z.string(),
            quantity: z.number(),
            unit_price: z.number(),
            line_total: z.number(),
          })
        ),
        total_amount: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        requires_extra_confirmation: z.boolean(),
        exceeds_default_budget: z.boolean(),
        default_budget: z.number().nullable(),
        max_total: z.number().nullable(),
        warnings: z.array(z.string()),
      },
    },
    async () => {
      try {
        const res = await previewOrder(user, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid confirmation_id from preview_order. For orders over ₹2,000, requires acknowledge_high_value: true after getting a second confirmation from the user.",
      inputSchema: {
        confirmation_id: z.string().min(1).describe("The confirmation_id returned by preview_order."),
        acknowledge_high_value: z.boolean().optional().describe("Required true when order total exceeds ₹2,000."),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        items: z.array(
          z.object({
            dishId: z.string(),
            name: z.string(),
            price: z.number(),
            quantity: z.number(),
            prepMinutes: z.number(),
            vegType: z.enum(["veg", "egg", "nonveg"]),
            jainFriendly: z.boolean(),
            allergens: z.array(z.string()),
          })
        ),
        total_amount: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        placed_at: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await placeOrder(user, args, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "track_order",
    {
      description: "Track the live status and ETA of an order owned by the user.",
      inputSchema: {
        order_id: z.string().uuid().describe("The order_id returned by place_order."),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
        can_cancel: z.boolean(),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        items: z.array(
          z.object({
            dishId: z.string(),
            name: z.string(),
            price: z.number(),
            quantity: z.number(),
            prepMinutes: z.number(),
            vegType: z.enum(["veg", "egg", "nonveg"]),
            jainFriendly: z.boolean(),
            allergens: z.array(z.string()),
          })
        ),
        total_amount: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        placed_at: z.string(),
        cancelled_at: z.string().nullable(),
      },
    },
    async (args) => {
      try {
        const res = await trackOrder(user, args.order_id, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an order owned by the user. Only allowed before the order reaches PREPARING.",
      inputSchema: {
        order_id: z.string().uuid().describe("The order_id to cancel."),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
        restaurant_id: z.string(),
        restaurant_name: z.string(),
        total_amount: z.number(),
        cancelled_at: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await cancelOrder(user, args.order_id, clock);
        return okResult(res);
      } catch (err) {
        return errResult(err);
      }
    }
  );

  return server;
}
