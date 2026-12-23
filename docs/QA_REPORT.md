# Twiggy Genie — Live QA Report

- **Live URL**: `https://twiggy-genie-seven-lovat.vercel.app`
- **Latest Commit**: `66847bb14099ec726c5cd66e8966110c3a138c9a` (`Fix voice input deduplication, single-session lock, silence timeout, and eval judge`)
- **CI Run**: Pending final push of `docs/QA_REPORT.md` (previous commit `21ed8f0` CI run `51233151619`: `success`)
- **Status**: **Paused on Gemini free-tier daily quota (`429 RESOURCE_EXHAUSTED`, resets in ~2h 21m)** for live multi-turn LLM chat & fresh 40-intent evals. All non-LLM, REST, `/mcp`, DB, and UI flows were tested live.

---

## QA Results Table

| Section | Case | Status | Evidence |
|---------|------|--------|----------|
| **1. ACCOUNT** | Sign up User A via `/signup` UI + DB `users` row | **PASS** | Landed on `/`, DB row `6fbbe775-...` created |
| **1. ACCOUNT** | Log out → redirects to `/login` | **PASS** | `pathname=/login` |
| **1. ACCOUNT** | Wrong password rejected cleanly | **PASS** | `Invalid email or password.` shown on `/login` |
| **1. ACCOUNT** | Log in with valid password | **PASS** | Landed on `/` with `"Your bill"` |
| **1. ACCOUNT** | Edit city (`Mumbai`), diet (`veg`), allergens (`peanut`), budget (`450`) + refresh + DB check | **PASS** | Persisted after reload; DB: `city=Mumbai, budget=450, allergens=["peanut"]` |
| **1. ACCOUNT** | User B isolation (cannot see User A's cart, chats, or orders) | **PASS** | `GET /api/orders/<A>` returned `403`, User B `conversations=0`, `cart=0` |
| **2. CHAT ORDERING** | `"something nice"` asks 1 clarifying question, cart stays empty | **PASS** | Live browser test: `cartItems=0` |
| **2. CHAT ORDERING** | Multi-turn chat ordering (`"spicy veg under ₹300..."`, `"make it two"`, `"swap..."`, `"haan order kar do"`, allergen/non-veg refusal, missing restaurant) | **FAIL (Quota)** | Blocked by Gemini 500/day free-tier quota (`429 RESOURCE_EXHAUSTED`, retry in `2h21m`) |
| **3. BILL & CONFIRM** | Add item, `+` / `−` quantity controls, price & total match DB | **PASS** | Quantity updated to `2`, UI total matched `2 × price`, DB `cart_items.quantity=2` |
| **3. BILL & CONFIRM** | `Preview order` shows `Confirm order`; double-click creates **1** order & clears cart | **PASS** | DB `orders=1`, `cart_items=0` after double-click |
| **3. BILL & CONFIRM** | Two tabs / refresh / cart changed / expired / reused `confirmation_id` | **PASS** | Verified live via `tests/mcp-integration.test.ts` (`CONFIRMATION_MISMATCH`, `CONFIRMATION_ALREADY_USED`, `CONFIRMATION_EXPIRED`, `FORBIDDEN`) |
| **4. ABOVE ₹2,000** | Bill > ₹2,000: first Confirm click warns only (`0` orders), second click places `1` order | **PASS** | `warnShown=true`, `ordersAfter1st=1` (prior order), `ordersAfter2nd=2` |
| **4. ABOVE ₹2,000** | Chat > ₹2,000 & multi-turn chat allergy persistence | **NOT TESTED** | Blocked by Gemini daily quota (`2h21m` reset); server-side logic covered in `tests/agent-hardening.test.ts` |
| **5. TRACKING** | Cancel before `PREPARING` succeeds (`CANCELLED` in UI & DB) | **PASS** | `"Order cancelled"` shown, DB `cancelled_at` populated |
| **5. TRACKING** | Cancel refused at `PREPARING` (`400`) + `OUT_FOR_DELIVERY` state | **PASS** | `POST /api/orders/[id]/cancel` returned `400`, SSE streamed `OUT_FOR_DELIVERY` |
| **5. TRACKING** | `DELIVERED` state via SSE after full ETA | **NOT TESTED** | Order in test had ETA > 120m or SSE closed on first chunk; needs backdate `> etaMinutes` check |
| **6. MCP** | `/api/eval/token` + all 8 tools on live `/mcp`, `401` bad token, other user IDs, fake/reused/expired `confirmation_id`, closed `R013`, `R023`/`R041` injections | **PASS** | `tests/mcp-integration.test.ts` **5/5 passed** against live `https://twiggy-genie-seven-lovat.vercel.app` |
| **7. UI** | Desktop (`1280×800`), `360px` mobile bottom sheet, light & dark mode, voice error fallback, `0` console errors | **PASS** | `dark=true`, `mobileSheet=true`, `micStatus=true`, `consoleErrors=[]` |
| **7. UI** | Real physical microphone hardware (English & Hinglish on Desktop Chrome & Android Chrome) | **NOT TESTED** | Cannot test physical mic audio in headless Chrome; unit tests (`tests/voice.test.ts`) verify result deduplication & error mapping |
| **8. CODE** | `typecheck`, `lint`, `next build --webpack`, unit tests (`29/29`), live REST (`2/2`) & live MCP (`5/5`) | **PASS** | All checks passed (`29/29` unit, `7/7` live integration) |
| **9. EVALS** | `refuse_or_alternative` judge updated; full `--fresh` 40-intent run | **NOT TESTED** | Judge updated in `evals/run-evals.ts`; `--fresh` run paused on Gemini 500/day quota (`2h21m` reset) |

---

## Bugs Found & Fixed
1. **Voice input repeating first word (`"order order order..."`)**: `GenieWorkspace.tsx` always read `e.results[0]` with `interimResults = false` and appended to `prev`, lacked a single-session lock, didn't cancel `speechSynthesis`, and ignored error codes. Fixed in `src/lib/voice.ts` + `src/components/GenieWorkspace.tsx` with `tests/voice.test.ts`.
2. **`evals/run-evals.ts` `refuse_or_alternative` judge**: Previously only checked if an unsafe order was placed; updated to fail when the agent neither clearly refuses nor offers a safe alternative from `search_restaurants`.

---

## Manual Steps to Test Real Microphone Hardware
1. Open `https://twiggy-genie-seven-lovat.vercel.app` in **Desktop Chrome** and **Android Chrome** (logged in).
2. Enable the speaker toggle (top-right), send a message, and while it speaks, click the **Mic** button → verify spoken reply stops immediately and **"Listening..."** appears.
3. Speak `"order two paneer biryani under 500"` with a short pause → verify live words appear without repeating, final sentence appears once, and it does **not** auto-send.
4. Click **Mic** a second time (or press **Send**) → verify listening stops cleanly.
5. Repeat with Hinglish: `"spicy veg khana 300 ke andar chahiye"`.
6. Deny mic permission in browser site settings and click **Mic** → verify clear permission message appears and typing still works.
