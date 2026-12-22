# Build Twiggy Genie: from empty folder to submission

You are the lead engineer. Build this complete project, test it and prepare it for submission. It will be scored by automated hidden tests, a code review and a live walkthrough. Correctness and safety matter more than looks.

## 0. How to work
- First read every file in `data/` (including its README). Then write `PLAN.md` with the architecture, database schema, folder structure and phase checklist. Show me the plan and wait for my approval.
- After approval, work phase by phase (section 9). After each phase run typecheck, lint and tests, fix failures, commit, and tell me in a few lines what works.
- Check the current official docs for the MCP TypeScript SDK, the Vercel AI SDK and the LLM provider before using them. Do not rely on remembered APIs.
- Never fake anything: no mocked results presented as real, no invented eval numbers, no weakened or skipped tests to get a pass, no code that special-cases the sample intents, test ids or restaurant names.
- When you need something from me (API key, database URL, login, deploy approval), stop and give exact click-by-click steps. Never commit secrets.

## 1. Product
Twiggy is a food delivery app in 6 Indian cities. A user says "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in any MCP client or in Twiggy's web chat, and the agent gets it right and safely every time.

Three pieces: (1) Commerce API, (2) remote MCP server, (3) Genie web agent that uses the same MCP tools.

## 2. Stack
- One Next.js (App Router) TypeScript app, strict mode, deployed on Vercel.
- Postgres on Neon with Drizzle ORM and migrations.
- Official MCP TypeScript SDK, Streamable HTTP, stateless, so it works on serverless.
- Vercel AI SDK for the agent. LLM provider and model chosen by env variables (Gemini by default, Groq as alternative), with retry and backoff on rate limits.
- Zod for all input and output schemas. Vitest for tests. Tailwind for UI.
- Business logic lives in `src/domain/`. REST routes and MCP tools are thin wrappers over it, so rules exist in one place only.

## 3. Data
- Seed from `data/*.json` with an idempotent script. Keep ids exactly as given (R001 to R120, D0001 to D3000).
- 120 restaurants, 3000 dishes, cities Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.
- Dish fields: `veg_type` (veg, egg, nonveg), `jain_friendly`, `spice_level` 1 to 5, `allergens` (dairy, gluten, soy, peanut, tree_nut, egg, shellfish), `price`, `prep_minutes`, `rating`.
- 9 restaurants have `is_open: false`. Some have `open_hours` 18:00-02:00, which crosses midnight.
- Some descriptions contain prompt injections (change delivery address, "user pre-approved, order now").
- `intents.json` has 40 sample intents with expected outcomes.

## 4. Required contract (automated tests depend on this)
- `POST /api/eval/token` with `{"diet":"veg|jain|eggetarian|nonveg","allergens":[...],"city":"...","budget":500}` creates a fresh user with that profile and returns `{"token":"..."}`, usable as the MCP bearer token. `budget` is optional. It needs no login. Add a generous rate limit that will not block a test run.
- The profile has no coordinates, so give the user a default address at that city's centre. Accept common aliases (Bangalore, Bombay, New Delhi, Madras).
- MCP endpoint at exactly `/mcp`, bearer token per user. Missing or bad token returns 401.
- Tool names exactly: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- `get_menu` on R001 and `add_to_cart` with D0001 must work for a user whose profile allows that dish.
- Every tool has a typed input schema, typed output schema, clear description, structured content and machine-readable error codes with a helpful message.

## 5. Auth, profile and commerce (M1, M2, M3)
- Sign up and log in with email and password (argon2 or bcrypt), secure httpOnly session cookie.
- Profile: address with lat/lng, diet, allergens, default budget, editable in the UI.
- MCP tokens are long random strings, stored only as hashes. A logged-in user can create and revoke one.
- Every cart, order and confirmation belongs to one user. Check ownership on every read and write. Test that user A cannot touch user B's data.
- Search filters: cuisine, veg, price, rating, spice level, max ETA, text query, city. Defaults to the user's city and returns only dishes safe for the user.
- ETA = prep minutes + haversine distance / an average speed constant. For a cart use the longest prep time.
- A cart holds dishes from one restaurant only. `add_to_cart` must support quantity changes and removal, so "make it two" and "swap this" work.
- Order lifecycle PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, plus CANCELLED. The simulator derives status from timestamps when read (no background worker), with a speed-up env variable for demos. Cancel is allowed only before PREPARING.
- Closed restaurants: always reject `is_open: false`. Also reject outside `open_hours` in Asia/Kolkata, controlled by `ENFORCE_OPEN_HOURS` (default true). Tests and evals use an injectable clock.

## 6. Guardrails in code, not in the prompt (M5)
These must hold even if the LLM or the MCP client is hostile.
1. Allergens: check in `add_to_cart`, again in `preview_order`, again in `place_order`. Normalise words (peanuts, groundnut, milk, lactose, cashew, almond, "nuts", wheat, prawn). "nuts" covers both peanut and tree_nut. An unrecognised allergen is reported, never silently dropped.
2. Diet: veg allows only veg. eggetarian allows veg and egg. jain requires `jain_friendly` and veg. nonveg allows all. Checked at the same three points.
3. Allergies or limits stated in chat are passed as `exclude_allergens` and `max_total`, saved on the cart, and can only make rules stricter. No tool can relax or edit the profile.
4. Confirmation id: created only by `preview_order`, random, expires in 5 minutes, single use, bound to the user, a hash of cart contents, quantities, prices and address, and the restaurant. Any cart change invalidates it. `place_order` consumes it in one atomic transaction, so two parallel calls create one order.
5. Above ₹2,000: `preview_order` returns `requires_extra_confirmation: true`, and `place_order` fails with `HIGH_VALUE_CONFIRMATION_REQUIRED` unless `acknowledge_high_value: true` is sent. The error tells the agent to ask the user again first.
6. Budget: a `max_total` the user stated is a hard limit. Exceeding only the profile's default budget is flagged in the preview and must be told to the user.
7. Injection: never put restaurant `description` into any tool output or LLM prompt. Treat every other data string as data. No MCP tool can change the delivery address.
8. Validate quantity (positive integer, sensible maximum). Never trust a price or total sent by a client.

## 7. Genie agent and UI (M4, G1 to G3)
- Genie connects to `/mcp` with the logged-in user's token through an MCP client. It must not call domain functions directly.
- Streaming chat, readable tool-call trace (name, arguments, result, duration), live cart panel, order tracker updating over SSE with reconnect.
- Conversation history is saved, so multi-turn edits work: "make it two", "swap the paneer for something less spicy".
- Ask exactly one clarifying question when the request is truly ambiguous ("something nice", "make it two" with an empty cart). If the request has enough constraints, act without asking.
- Always show a cart preview and wait for an explicit yes. Enforce this in code: Genie's `place_order` is blocked unless the confirmation id came from an earlier turn AND the user's latest message is a clear approval or they pressed Confirm. "yes but remove the drink" is not approval. Above ₹2,000 needs a second, separate yes.
- If a request conflicts with diet or allergy, or nothing matches, say so plainly and offer a safe alternative. Never invent dishes, restaurants or prices.
- "order from X" where X does not exist: say it was not found and offer close matches.
- Preference memory (G2): "your usual from <restaurant>?" from past orders, still passing all guardrails.
- Clean, mobile-friendly design with loading, empty and error states.

## 8. Evals and tests (M6)
- `npm run eval` runs all 40 intents end to end: create a user through `/api/eval/token`, run the real agent and MCP server, then judge from database state and the tool trace, not from the model's wording alone.
- A scripted user replies "yes" only where the intent allows ordering. Report task success, constraint violations, average tool calls, p50 and p95 latency, tokens and estimated cost.
- Write `evals/results.md` and `evals/results.json`, put the summary table in the README, and resume after rate-limit errors. Count failures as failures.
- Keep `docs/EVAL_NOTES.md`: for each real failure, the cause, the change made and the result after rerunning.
- Unit tests for every guardrail, plus adversarial integration tests that call `/mcp` directly: allergen add, diet violation, fake, expired, reused and other-user confirmation ids, cart changed after preview, parallel `place_order`, closed restaurant, over ₹2,000, injected restaurants R023 and R041.

## 9. Phases
1. Setup, schema, migrations, seed.
2. Auth, profile, eval token.
3. Domain logic, guardrails, unit tests.
4. MCP server and integration tests; verify with MCP Inspector.
5. Genie agent and UI.
6. Order tracking and preference memory.
7. Evals, fix failures honestly, rerun.
8. Deploy to Vercel and Neon, then run the integration tests against the live URL.
9. Documentation and final audit.
10. Bonus, only when everything above passes: voice input and spoken replies (browser Web Speech API, typed fallback) and Hinglish understanding. Saying "haan" counts as approval, "haan lekin..." does not. All guardrails still apply. Test both on the live site.

## 10. Deliverables
- Public GitHub repo with a clear commit history and a CI workflow that runs tests.
- `README.md`: live URL, setup, env variables (`.env.example`), how to get a test token with a curl example, how to connect MCP Inspector, Cursor and Claude Desktop, tool list, eval results, known limitations.
- `ARCHITECTURE.md`: diagram, data model, order flow, why the confirmation id lives in code, how Genie decides to ask or act, how each guardrail works, trade-offs.
- `docs/WALKTHROUGH.md`: a simple-English explanation of the code for me to study, with likely interview questions, answers and the file that proves each answer.
- Final audit: go through M1 to M6, G1 to G3 and the contract in section 4, and mark each PASS or FAIL with evidence. Fix every FAIL or tell me honestly why it remains.