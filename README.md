# Twiggy Genie

AI food delivery concierge and stateless remote MCP server across 6 Indian cities (**Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune**), built with Next.js (App Router, TypeScript strict mode), Neon PostgreSQL + Drizzle ORM, the official MCP TypeScript SDK, and the Vercel AI SDK.

**Live URL:** [https://twiggy-genie-seven-lovat.vercel.app](https://twiggy-genie-seven-lovat.vercel.app)

---

## Features

- **Single Domain Core (`src/domain/`)**: Diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergen normalization & conflict checks, Haversine ETA, `Asia/Kolkata` open-hours enforcement, single-restaurant cart, atomic single-use `confirmation_id`, > ₹2,000 double confirmation, and prompt-injection stripping.
- **Stateless Remote MCP Server (`/mcp`)**: Built with `@modelcontextprotocol/sdk` (`WebStandardStreamableHTTPServerTransport`), Bearer token auth, typed Zod input/output schemas, structured content, and machine-readable error codes.
- **Genie Web Agent (`/api/chat`)**: Connects to `/mcp` over HTTP via `StreamableHTTPClientTransport` (never calls `src/domain/` directly). Enforces explicit user approval in code before `place_order`, streams responses with tool-call traces, live cart, SSE order tracking, preference memory (*"your usual"*), and Web Speech API voice input/output + Hinglish support.

---

## Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables:** Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: Neon PostgreSQL connection string
   - `SESSION_SECRET`: Random 32+ character string for signing session cookies
   - `LLM_PROVIDER`: `gemini` (default; automatically falls back per-step to Groq on 429/503 if `GROQ_API_KEY` is set)
   - `LLM_MODEL`: e.g. `gemini-2.5-flash`
   - `GOOGLE_GENERATIVE_AI_API_KEY` / `GROQ_API_KEY`
   - `GROQ_MODEL`: e.g. `openai/gpt-oss-120b` (verified against Groq's `/models` endpoint before fallback)
   - `ENFORCE_OPEN_HOURS`: `true` (default) or `false` (set to `false` on Vercel so automated tests/demos work at any IST hour; restaurants with `is_open: false` are **always** blocked regardless of this setting)
   - `ORDER_SPEED_MULTIPLIER`: `1` (default; set higher e.g. `60` for fast demo transitions)
   - `NEXT_PUBLIC_APP_URL`: App base URL (e.g. `http://localhost:3000`)
3. **Run migrations & seed:**
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
4. **Run locally:**
   ```bash
   npm run dev
   ```

---

## Get a Test Token (`curl`)

Create an isolated eval user (with city-centre coordinates) and receive a Bearer token for `/mcp`:

```bash
curl -X POST https://twiggy-genie-seven-lovat.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bangalore","budget":500}'
```

Response:
```json
{ "token": "twg_..." }
```

---

## Connecting MCP Clients

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
- **Transport Type:** Streamable HTTP
- **URL:** `https://twiggy-genie-seven-lovat.vercel.app/mcp`
- **Header:** `Authorization: Bearer <your-token>`

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-seven-lovat.vercel.app/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "https://twiggy-genie-seven-lovat.vercel.app/mcp",
        "--header",
        "Authorization: Bearer <your-token>"
      ]
    }
  }
}
```

---

## MCP Tools (`/mcp`)

| Tool | Description |
|------|-------------|
| `search_restaurants` | Search open restaurants & safe dishes filtered by city, cuisine, query, diet, price, rating, spice level, ETA, and allergens. |
| `get_menu` | Fetch a restaurant's safe menu (never exposes `description`). |
| `add_to_cart` | Add, update quantity, or remove a dish; enforces single-restaurant cart & stricter-only `exclude_allergens` / `max_total`. |
| `view_cart` | View current cart items, subtotal, ETA, and active constraints. |
| `preview_order` | Validate cart & generate a single-use, 5-minute `confirmation_id` bound to cart hash + address. |
| `place_order` | Atomically consume `confirmation_id` and place order (requires `acknowledge_high_value: true` above ₹2,000). |
| `track_order` | Get live timestamp-derived order status (`PLACED` → `DELIVERED` / `CANCELLED`) for the owning user. |
| `cancel_order` | Cancel an order owned by the user before `PREPARING`. |

---

## Eval Results (40 Intents)

> **Note:** The eval runs below were recorded on **older code** prior to the latest voice-input, Gemini→Groq fallback, context compaction, and UI/bug-fix updates (latest code commit: `1f59a1c`). A fresh 40-intent rerun was not run to save API quota.

Evaluated end-to-end against `/mcp` and the database (`npm run eval`) using `gemini` / `gemini-2.5-flash`:

| Metric | Run 1 (Baseline) | Run 2 (Agent Fixes) | Run 3 (DB Optimizations) |
|--------|------------------|---------------------|--------------------------|
| **Task Success** | 31/40 (77.5%) | **37/40 (92.5%)** | 35/40 (87.5%)* |
| **Constraint Violations** | 0 | **0** | **0** |
| **Avg Tool Calls** | 3.83 | 2.75 | **2.48** |
| **p50 Latency** | 15,596 ms | 13,656 ms | **12,936 ms** |
| **p95 Latency** | 58,657 ms | 36,484 ms | **25,229 ms** |
| **Total Tokens** | 746,966 | 528,988 | **405,508** |
| **Estimated Cost (USD)** | $0.1158 | $0.0827 | **$0.0635** |

*\*Run 3 hit Gemini's 500/day free-tier request cap on the final intents after 3 full eval runs; all failures are counted honestly.*

See [evals/results.md](evals/results.md) and [docs/EVAL_NOTES.md](docs/EVAL_NOTES.md) for per-intent results and failure analysis.

---

## Live Screenshots & Verification Log

All screenshots below were captured directly from the live deployment (`https://twiggy-genie-seven-lovat.vercel.app`) with no tokens, API keys, or personal details exposed.

| Check | Tested At (IST) | Screenshot |
|-------|-----------------|------------|
| **Chat order & dish rows** (automatic Gemini → Groq `openai/gpt-oss-120b` fallback) | `2026-12-23 11:22 IST` | ![Chat order](docs/screenshots/chat-order.png) |
| **Restaurant bill & Confirm button** (`Preview order` → `Confirm order · ₹272`) | `2026-12-23 11:22 IST` | ![Bill confirm](docs/screenshots/bill-confirm.png) |
| **Order tracking** (`Sweet Corner 85`, ₹272, DB-verified `Placed` 5-step tracker) | `2026-12-23 11:22 IST` | ![Order tracking](docs/screenshots/order-tracking.png) |
| **MCP Inspector** (Streamable HTTP `/mcp`, `initialize` + `tools/list`) | `2026-12-23 11:28 IST` | ![MCP Inspector](docs/screenshots/mcp-inspector.png) |
| **Live REST & MCP integration suites** (`tests/rest-api.test.ts` 2/2, `tests/mcp-integration.test.ts` 5/5) | `2026-12-23 10:54 IST` | — |

---

## Known Limitations

- **LLM daily limits & Groq fallback rate limits**: Gemini free tier has a daily request cap; automatic per-step fallback to Groq (`openai/gpt-oss-120b`) has an 8,000 tokens/minute free-tier limit, so rapid multi-step turns can still hit rate limits (in which case the chat asks you to try again in a minute while keeping your cart, bill panel, and `/mcp` server working).
- **Dataset coverage for Biryani in Pune & Delhi**: `data/restaurants.json` and `data/dishes.json` contain 0 Biryani restaurants/dishes in Pune and Delhi, so Intents #5, #15, and #29 honestly report unavailability and offer safe alternatives rather than fabricating items.
- **In-memory rate limiting on `/api/eval/token`**: Per-serverless-instance window (200 req/min/IP); multi-region production deployments should back this with Redis.
- **Browser Voice API**: Web Speech API (`SpeechRecognition` / `speechSynthesis`) is browser-dependent (best supported in Chrome/Edge); text input always works as a fallback.
