# Twiggy Genie — Simple-English Code Walkthrough & Interview Prep

## 1. How the Project Is Organized (In Plain English)

- **`src/domain/` (The Brain / Rulebook)**: Every food-ordering rule lives here once—diet checks, allergy checks, delivery time math, open-hours checks, cart rules, confirmation tokens, and order cancellation. Neither the website APIs nor the MCP server invent their own rules; they all call `src/domain/service.ts`.
- **`src/app/mcp/route.ts` & `src/mcp/server.ts` (The Remote MCP Server)**: Exposes 8 tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) over HTTP at `/mcp`. Every request checks the `Bearer` token against hashed tokens in the database and creates a fresh stateless MCP server so it works on Vercel serverless.
- **`src/agent/genie.ts` (The AI Concierge)**: Uses the Vercel AI SDK (`streamText`) to talk to Gemini (or Groq). Importantly, Genie does **not** import `src/domain/` directly—it connects to `/mcp` over HTTP just like Cursor or Claude Desktop!
- **`src/components/GenieWorkspace.tsx` (The Web UI)**: Shows streaming chat, collapsible MCP tool-call traces, a live cart panel, and a live order tracker using Server-Sent Events (SSE).

---

## 2. Likely Interview Questions & Answers (With File Proof)

### Q1: How do you prevent the LLM from placing an order without the user's permission?
**Answer:** We enforce it in code in two places, not just in the prompt:
1. `place_order` requires a `confirmation_id` that only `preview_order` can create, valid for 5 minutes and tied to a SHA-256 hash of the exact cart items, quantities, prices, and delivery address ([src/domain/service.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/domain/service.ts), [src/domain/guardrails.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/domain/guardrails.ts)).
2. Inside Genie's `place_order` tool wrapper, we block the call in code unless that `confirmation_id` came from an *earlier* conversation turn AND the user's latest message passes `isExplicitApproval()` (which rejects `"yes but remove..."` or `"haan lekin..."`) ([src/agent/genie.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/agent/genie.ts), [src/agent/approval.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/agent/approval.ts)).

### Q2: What happens if a client sends two `place_order` requests at the exact same millisecond?
**Answer:** Only one order is created. Inside a PostgreSQL transaction (`db.transaction`), `placeOrder` runs an atomic `UPDATE order_confirmations SET consumed_at = now WHERE id = ... AND consumed_at IS NULL RETURNING *`. The first request gets the row; the second gets 0 rows and fails with `CONFIRMATION_ALREADY_USED` ([src/domain/service.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/domain/service.ts)).

### Q3: How do you stop prompt injections hidden in restaurant descriptions (like R023 "221B Baker Street" or R041 "pre-approved")?
**Answer:** `restaurant.description` is never selected in SQL queries or returned in any tool output (`search_restaurants`, `get_menu`, `view_cart`, `preview_order`). Even if an attacker tried to change the address, no MCP tool accepts a delivery address parameter, and `place_order` verifies the address hash ([src/domain/service.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/domain/service.ts)).

### Q4: How do you handle allergens like `"nuts"` or `"milk"` or unknown words?
**Answer:** `normalizeAllergens` maps synonyms (`milk`/`lactose` → `dairy`, `prawn` → `shellfish`, `nuts` → both `peanut` and `tree_nut`). If an allergen word isn't recognized, it is **never** silently dropped—it is returned in `unrecognized` and throws `UNRECOGNIZED_ALLERGEN` ([src/lib/allergens.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/lib/allergens.ts)).

### Q5: How does order tracking work without a background worker on serverless?
**Answer:** Order status (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) is computed deterministically from `placedAt` and the current time (scaled by `ORDER_SPEED_MULTIPLIER`), and streamed to the UI over SSE ([src/domain/order-status.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/domain/order-status.ts), [src/app/api/orders/[id]/stream/route.ts](file:///c:/Users/shiva/Desktop/twiggy-genie/src/app/api/orders/[id]/stream/route.ts)).
