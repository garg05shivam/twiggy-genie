# Twiggy Genie — Engineering Plan

## 1. Architecture Overview

Twiggy Genie is a single Next.js (App Router, TypeScript strict mode) application deployed on Vercel with Neon PostgreSQL (Drizzle ORM). It consists of three layers built over a single shared domain core:

1. **Shared Domain Core (`src/domain/`)**:
   - All business rules, dietary/allergen normalization & validation, Haversine ETA calculation, open-hours enforcement (`Asia/Kolkata` with injectable clock), cart single-restaurant invariant, atomic single-use `confirmation_id` lifecycle, high-value (> ₹2,000) and budget checks, order status simulation, and prompt-injection stripping (`description` never exposed).
   - Both REST routes and MCP tools are thin wrappers over `src/domain/`, ensuring rules exist in one place only.

2. **Commerce & Auth REST API (`src/app/api/`)**:
   - `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (bcrypt/argon2 + httpOnly session cookie).
   - `GET/PATCH /api/profile` (city, address + lat/lng, diet, allergens, defaultBudget).
   - `GET/POST/DELETE /api/tokens` (generate/revoke hashed MCP bearer tokens).
   - `POST /api/eval/token` (unauthenticated with generous rate limit; creates fresh user with city-centre coordinates & returns bearer token).
   - `GET /api/orders`, `GET /api/orders/[id]`, `GET /api/orders/[id]/stream` (SSE order status updates), `POST /api/orders/[id]/cancel`.
   - `GET/POST /api/cart`, `GET/DELETE /api/conversations`, `POST /api/chat` (streaming Genie agent).

3. **Stateless Remote MCP Server (`src/app/mcp/route.ts`)**:
   - Official `@modelcontextprotocol/sdk` Streamable HTTP transport (`WebStandardStreamableHTTPServerTransport` / stateless per-request server) at `/mcp`.
   - Bearer token auth (`Authorization: Bearer <token>`), returning `401` on missing/invalid/revoked token.
   - Exposes exact tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
   - Typed Zod input/output schemas, structured content, and machine-readable error codes.

4. **Genie Web Agent & UI (`src/agent/` & `src/app/`)**:
   - Connects to `/mcp` via an MCP client (`StreamableHTTPClientTransport`) using the logged-in user's token—never calls `src/domain/` directly.
   - Vercel AI SDK (`streamText` + provider abstraction for Gemini default / Groq fallback + exponential backoff on rate limits).
   - Code-enforced ordering gate: `place_order` is blocked in Genie unless `confirmation_id` came from an earlier turn AND the user's latest message is an explicit approval (or Confirm button click), with a separate second confirmation for orders > ₹2,000.
   - Streaming chat UI with tool-call trace (name, args, result, duration), live cart panel, SSE order tracker, profile/token settings, and preference memory ("your usual from <restaurant>").

---

## 2. Database Schema (PostgreSQL + Drizzle ORM)

- **`users`**: `id` (uuid PK), `email` (unique, nullable for eval users), `passwordHash` (nullable for eval users), `name`, `city`, `addressLabel`, `lat`, `lng`, `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens` (jsonb `string[]`), `defaultBudget` (integer, nullable), `isEval` (boolean), `createdAt`, `updatedAt`.
- **`mcp_tokens`**: `id` (uuid PK), `userId` (FK -> users), `name`, `tokenHash` (unique sha256), `lastUsedAt`, `revokedAt`, `createdAt`.
- **`restaurants`**: `id` (text PK, `R001`..`R120`), `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating` (real), `openHours`, `isOpen` (boolean), `priceBand` (integer).
- **`dishes`**: `id` (text PK, `D0001`..`D3000`), `restaurantId` (FK -> restaurants), `name`, `vegType` (`veg` | `egg` | `nonveg`), `jainFriendly` (boolean), `spiceLevel` (integer), `allergens` (jsonb `string[]`), `price` (integer), `prepMinutes` (integer), `rating` (real).
- **`carts`**: `id` (uuid PK), `userId` (unique FK -> users), `restaurantId` (FK -> restaurants, nullable), `excludeAllergens` (jsonb `string[]`), `maxTotal` (integer, nullable), `updatedAt`.
- **`cart_items`**: `id` (uuid PK), `cartId` (FK -> carts, cascade), `dishId` (FK -> dishes), `quantity` (integer).
- **`order_confirmations`**: `id` (text PK, random token), `userId` (FK -> users), `cartId` (FK -> carts), `restaurantId` (FK -> restaurants), `cartHash` (text), `totalAmount` (integer), `requiresExtraConfirmation` (boolean), `expiresAt` (timestamp), `consumedAt` (timestamp, nullable), `createdAt`.
- **`orders`**: `id` (uuid PK), `userId` (FK -> users), `restaurantId` (FK -> restaurants), `deliveryAddress`, `deliveryLat`, `deliveryLng`, `totalAmount` (integer), `etaMinutes` (integer), `placedAt` (timestamp), `cancelledAt` (timestamp, nullable), `itemsSnapshot` (jsonb).
- **`conversations`**: `id` (uuid PK), `userId` (FK -> users), `title`, `createdAt`, `updatedAt`.
- **`messages`**: `id` (uuid PK), `conversationId` (FK -> conversations, cascade), `role` (`user` | `assistant`), `content` (text), `toolTraces` (jsonb), `createdAt`.

---

## 3. Folder Structure

```
twiggy-genie/
├── data/                       # Provided dataset (restaurants, dishes, intents)
├── docs/                       # EVAL_NOTES.md, WALKTHROUGH.md
├── evals/                      # eval runner, results.json, results.md
├── drizzle/                    # Generated SQL migrations
├── src/
│   ├── app/                    # Next.js App Router pages & API routes
│   │   ├── api/                # REST endpoints (auth, profile, tokens, eval/token, cart, orders, chat)
│   │   ├── mcp/route.ts        # Stateless Streamable HTTP MCP server
│   │   └── ...                 # UI pages (chat, login, signup, profile, orders)
│   ├── agent/                  # Genie AI SDK agent, system prompt, approval gate, provider config
│   ├── db/                     # Drizzle client, schema.ts, seed.ts
│   ├── domain/                 # Pure/DB business logic & guardrails (single source of truth)
│   ├── mcp/                    # MCP tool definitions & handlers wrapping src/domain/
│   └── lib/                    # Auth helpers, rate limiter, geo/clock utils, allergen normalizer
├── tests/                      # Vitest unit & adversarial integration tests
├── .env.example
├── ARCHITECTURE.md
├── PLAN.md
└── README.md
```

---

## 4. Phase Checklist

- [ ] **Phase 1**: Setup, schema, migrations, seed (`Next.js`, `Drizzle`, `Vitest`, `Tailwind`, `data/*.json` idempotent seed).
- [ ] **Phase 2**: Auth, profile, MCP token management, `POST /api/eval/token` with city aliases & rate limit.
- [ ] **Phase 3**: Domain logic, all 8 guardrails in `src/domain/`, and comprehensive unit tests.
- [ ] **Phase 4**: Stateless Streamable HTTP `/mcp` server, 8 exact tools, adversarial integration tests, MCP Inspector verification.
- [ ] **Phase 5**: Genie agent (MCP client + Vercel AI SDK + code-enforced approval gate) and streaming web UI.
- [ ] **Phase 6**: Order tracking over SSE + preference memory ("your usual").
- [ ] **Phase 7**: End-to-end evals across all 40 intents (`evals/results.md`, `evals/results.json`, `docs/EVAL_NOTES.md`), fix failures honestly, rerun.
- [ ] **Phase 8**: Deploy to Vercel and Neon, run integration tests against live URL.
- [ ] **Phase 9**: Documentation (`README.md`, `ARCHITECTURE.md`, `docs/WALKTHROUGH.md`), CI workflow, final audit (M1–M6, G1–G3, section 4).
- [ ] **Phase 10**: Bonus — Voice input/output (Web Speech API + fallback) and Hinglish understanding (`haan` vs `haan lekin...`), tested on live site.
