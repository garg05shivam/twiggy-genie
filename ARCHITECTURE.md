    # Twiggy Genie — Architecture

    ## System Overview

    ```mermaid
    flowchart LR
        U[User / Browser] -->|HTTPS + Session Cookie| UI[Next.js App Router UI]
        UI -->|POST /api/chat SSE| Agent[Genie Agent - Vercel AI SDK]
        UI -->|GET /api/orders/:id/stream SSE| Domain
        Agent -->|Streamable HTTP + Bearer Token| MCP["/mcp Stateless MCP Server"]
        Ext[Cursor / Claude / MCP Inspector] -->|Streamable HTTP + Bearer Token| MCP
        MCP --> Domain["src/domain/ (Single Source of Truth)"]
        REST["REST API (/api/*)"] --> Domain
        Domain --> DB[(Neon PostgreSQL + Drizzle ORM)]
    ```

    ---

    ## Data Model (PostgreSQL + Drizzle ORM)

    - **`users`**: User profile (`city`, `addressLabel`, `lat`, `lng`, `diet`, `allergens`, `defaultBudget`, `isEval`). Eval users have `email = null` and city-centre coordinates.
    - **`mcp_tokens`**: SHA-256 hashes of long random `twg_...` bearer tokens (`revokedAt`, `lastUsedAt`). Plaintext tokens are never stored.
    - **`restaurants`** (`R001`–`R120`) & **`dishes`** (`D0001`–`D3000`): Seeded idempotently from `data/*.json`.
    - **`carts`** & **`cart_items`**: One cart per user, enforcing a single `restaurantId` and storing chat-level stricter constraints (`excludeAllergens`, `maxTotal`).
    - **`order_confirmations`**: Single-use, 5-minute TTL, random `conf_...` IDs bound to `userId`, `restaurantId`, and `cartHash` (SHA-256 of items, quantities, prices, and delivery address).
    - **`orders`**: Immutable `itemsSnapshot`, `totalAmount`, `etaMinutes`, `placedAt`, `cancelledAt`. Status is derived from timestamps on read.
    - **`conversations`** & **`messages`**: Persistent multi-turn chat history + `toolTraces` JSONB.

    ---

    ## Order Flow & Why `confirmation_id` Lives in Code

    1. User asks Genie to order → Genie calls `search_restaurants` / `get_menu` → `add_to_cart` → `preview_order`.
    2. `preview_order` computes a deterministic `cartHash` over `(userId, restaurantId, deliveryAddress, lat, lng, sorted items + prices)`, generates a random `confirmation_id` with a 5-minute expiry, and persists it in `order_confirmations`.
    3. **Why in code, not in the prompt?**
    - An LLM or hostile MCP client could hallucinate a `confirmation_id`, reuse an old one, modify the cart after preview, or fire parallel `place_order` calls.
    - `place_order` runs inside `db.transaction()`: it atomically executes `UPDATE order_confirmations SET consumed_at = now WHERE id = $1 AND user_id = $2 AND consumed_at IS NULL RETURNING *`. Only one parallel call can win; any cart/address change causes `CONFIRMATION_MISMATCH`; expired tokens return `CONFIRMATION_EXPIRED`.
    - In addition, Genie's `place_order` wrapper checks in code that `confirmation_id` came from an **earlier** turn's `preview_order` trace AND that the user's latest message is an unambiguous approval (`isExplicitApproval`, rejecting `"yes but..."` / `"haan lekin..."`).

    ---

    ## How Genie Decides to Ask vs Act

    - **Ask (1 clarifying question, 0 unnecessary tools)**: When the request is truly underspecified (e.g., `"something nice"`, or `"make it two"` with an empty cart).
    - **Act immediately**: When the request provides actionable constraints (e.g., `"light jain lunch"`, `"spicy under 300 in 30 mins"`), Genie searches, adds a safe top-rated match, previews the order, and waits for confirmation.
    - **Refuse or offer safe alternative**: When a dish conflicts with profile diet/allergens (e.g., `"prawn curry"` with `shellfish` allergy) or doesn't exist in that city, Genie explains plainly and suggests safe alternatives.

    ---

    ## Guardrails Summary

    1. **Diet & Allergen Filtering**: Enforced at `search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, and `place_order`. Allergen synonyms (`nuts` → `peanut` + `tree_nut`, `milk`/`lactose` → `dairy`, `prawn` → `shellfish`, etc.) are normalized; unrecognized allergens throw `UNRECOGNIZED_ALLERGEN`.
    2. **Stricter-Only Chat Constraints**: Chat-stated `exclude_allergens` persist for the entire conversation, while a spoken budget (`max_total`) applies to the current order only (reset after `place_order` succeeds, replaced when a new explicit budget is stated, and preserved on `"make it two"`). Profile diet and allergens are never relaxed.
    3. **High-Value (> ₹2,000) Double Confirmation**: `preview_order` sets `requires_extra_confirmation: true`; `place_order` rejects with `HIGH_VALUE_CONFIRMATION_REQUIRED` unless `acknowledge_high_value: true` is sent after a second user confirmation.
    4. **Prompt Injection Defense**: `restaurant.description` is never selected or returned by any domain function, REST route, or MCP tool. No MCP tool can alter the user's delivery address.
    5. **Open Hours & Closed Restaurants**: `is_open: false` is always rejected (even when `ENFORCE_OPEN_HOURS=false`); `open_hours` (including midnight-crossing `18:00-02:00`) are checked in `Asia/Kolkata` when `ENFORCE_OPEN_HOURS=true`. On Vercel demo/eval deployments, `ENFORCE_OPEN_HOURS=false` can be set so automated tests can order at any hour while permanently closed restaurants (`is_open: false`) remain strictly blocked.

    ---

    ## Trade-Offs

    - **Stateless MCP (`sessionIdGenerator: undefined`)**: Eliminates sticky-session issues on Vercel serverless, at the cost of not supporting server-initiated SSE push on `GET /mcp` (returns `405`, while order tracking uses `/api/orders/[id]/stream` SSE).
    - **Timestamp-Derived Order Status**: Zero background workers needed on serverless; `ORDER_SPEED_MULTIPLIER` scales time for live demos.
    - **In-Memory Rate Limiter on `/api/eval/token`**: Simple and fast per-instance protection; for multi-region production scale, Redis/Upstash would be used.
- **Model-Side Context Compaction**: `compactToolResultForModel` and `buildModelMessages` in `src/agent/genie.ts` trim search/menu payloads and older turns sent to the LLM so multi-step turns fit within Groq's 8,000 TPM fallback cap, without altering `/mcp` tool outputs or UI traces.
