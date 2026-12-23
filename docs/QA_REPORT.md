# Twiggy Genie — Live QA Report

- **Live URL**: `https://twiggy-genie-seven-lovat.vercel.app`
- **Latest Code Commit**: `6b16bf6`
- **LLM Mode During Live QA**: Gemini primary (`gemini-2.5-flash`) with automatic per-step fallback to Groq (`openai/gpt-oss-120b`, 8,000 TPM free-tier cap).

---

## Status of the Three Requested Items

1. **Voice Input Fixes**:
   - **Code fix & unit tests**: **DONE** — fixed repeated-word bug (`src/lib/voice.ts`, `src/components/GenieWorkspace.tsx`), added single-session lock + `voiceSessionIdRef` / `isActiveVoiceSession` guard ignoring late `onresult`/`onerror`/`onend` from superseded or aborted sessions, `abort()` on Send, `speechSynthesis.cancel()`, `continuous=true` + `interimResults=true`, 4.5s silence timeout, stop on pagehide, clear error messages, and `tests/voice.test.ts` (**4/4 passed**).
   - **Real physical microphone hardware (Desktop Chrome & Android Chrome)**: **NOT TESTED** — cannot be proven in headless Chrome; manual verification steps are below.
2. **Missing QA Cases**:
   - **Section 5 (`DELIVERED` via SSE)**: **PASS** (`eta=21m`, backdated `3600s` → SSE returned `"status":"DELIVERED"`).
   - **Section 2 (Non-veg refusal, missing restaurant, clarifying question)**: **PASS** (`"chicken biryani"` refused for veg user; `"Atlantis Kitchen 999"` reported not found with matches; `"something nice"` asked 1 clarifying question with empty cart).
   - **Section 2 (`"order spicy veg under ₹300 in 30 minutes, no peanuts"` → `"make it two"` → `"haan order kar do"`)**: **FAIL (Groq 8,000 TPM cap)** — under Groq fallback (`openai/gpt-oss-120b`), Turn 1 called `search_restaurants` + `add_to_cart` (`Kadai Paneer (Regular)`, `maxTotal=300` in DB) in the same turn, then hit Groq's 8,000 TPM rate limit on step 3 (`preview_order`: `Limit 8000, Used 3677, Requested 5937`). *(Same-turn `search_restaurants → add_to_cart → preview_order` succeeded on Gemini in Section 4 Turn 1, and a separate Groq order `"order a masala dosa under ₹400"` → `"Yes, confirm order"` created order `d13670b3-1deb-40d9-af67-6aed2d3b18aa` in Neon DB.)*
   - **Section 4 (Chat > ₹2,000 + chat allergy persistence)**: **PASS** — on Gemini (`gemini-2.5-flash`), `"order 15 medu vada, no dairy"` ran `[search_restaurants, add_to_cart, preview_order]` in the same turn (`excl=["dairy"]`); 1st `"yes"` showed the ₹5,115 > ₹2,000 warning (`0` orders); 2nd `"yes"` placed `1` order (`₹5,115`). Bill > ₹2,000 double confirmation also **PASS** (`ordersAfter1st=1, ordersAfter2nd=2`).
3. **Fresh 40-Intent Eval**:
   - **SKIPPED** on latest code because Gemini's 500/day free-tier quota is exhausted and Groq's free tier has an 8,000 TPM cap. Published eval numbers in `README.md` and `docs/EVAL_NOTES.md` are from **older code** (before commits `a6b072f`, `66847bb`, and `461a646`).

---

## Full QA Results Table

| Section | Case | Status | Evidence |
|---------|------|--------|----------|
| **1. ACCOUNT** | Signup, Logout, Wrong password, Login, Edit profile (`Mumbai`, `veg`, `peanut`, `₹450`) + refresh + DB, User B isolation (`403`) | **PASS** | Verified in headless Chrome + Neon DB |
| **2. CHAT ORDERING** | `"something nice"` (1 clarifying question, empty cart) | **PASS** | Live browser (`cartItems=0`) |
| **2. CHAT ORDERING** | `"order a masala dosa under ₹400"` → `"Yes, confirm order"` (via Groq fallback) | **PASS** | Order `d13670b3-...` (`Sweet Corner 85`, `₹272`) in DB |
| **2. CHAT ORDERING** | Non-veg for veg user (`"chicken biryani"`), non-existent restaurant (`"Atlantis Kitchen 999"`) | **PASS** | Refused cleanly (`0` orders); reported not found with Bengaluru matches |
| **2. CHAT ORDERING** | Multi-turn `"order spicy veg under ₹300..."` → `"make it two"` → `"haan order kar do"` (Groq fallback) | **FAIL** | Groq added `Kadai Paneer (Regular)` (`maxTotal=300`), then hit 8,000 TPM cap on `preview_order` (`orders=0`) |
| **3. BILL & CONFIRM** | `+`/`−` qty, `Preview order` → `Confirm` double-click (1 order, cart cleared), cart changed / expired / reused / other-user `confirmation_id` | **PASS** | Verified in Chrome + DB + live `tests/mcp-integration.test.ts` |
| **4. ABOVE ₹2,000** | Bill > ₹2,000: 1st click warns only (`0` new orders), 2nd click places `1` order; chat allergy `"no dairy"` persisted | **PASS** | `warnShown=true, ordersAfter1st=1, ordersAfter2nd=2, cartExcl=["dairy"]` |
| **4. ABOVE ₹2,000** | Chat > ₹2,000 two-turn `"yes"` flow (`"order 15 medu vada, no dairy"` → `"yes"` → `"yes"`) | **PASS** | Turn 1 `[search_restaurants,add_to_cart,preview_order]` (`excl=["dairy"]`); `1stYesOrders=0`, `2ndYesOrders=1` (`₹5,115`) |
| **5. TRACKING** | Cancel before `PREPARING` (`CANCELLED`), cancel refused at `PREPARING` (`400`), `OUT_FOR_DELIVERY` & `DELIVERED` SSE | **PASS** | Verified via live UI, REST, SSE (`"status":"DELIVERED"`) & DB |
| **6. MCP** | `/api/eval/token` + all 8 tools on live `/mcp`, `401`, ownership, closed `R013`, `R023`/`R041` | **PASS** | `tests/mcp-integration.test.ts` **5/5 passed** on live URL |
| **7. UI** | Desktop, `360px` mobile bottom sheet, light/dark mode, mic fallback, `0` console errors | **PASS** | `dark=true, mobileSheet=true, micStatus=true, consoleErrors=[]` |
| **7. UI** | Real physical mic hardware (English & Hinglish on Desktop & Android Chrome) | **NOT TESTED** | Headless Chrome has no mic hardware |
| **8. CODE** | `typecheck`, `lint`, `next build --webpack`, unit tests (`33/33`), live REST (`2/2`), live MCP (`5/5`) | **PASS** | Unit tests, `typecheck`, and `lint` passed after `6b16bf6`; REST/MCP/build verified prior on `461a646` |
| **9. EVALS** | Fresh 40-intent eval on latest code | **NOT TESTED (Skipped)** | Published eval numbers are from older code |

---

## Manual Steps to Test Real Microphone Hardware
1. Open `https://twiggy-genie-seven-lovat.vercel.app` in **Desktop Chrome** and **Android Chrome**.
2. Enable the speaker toggle, send a message, and while it speaks, click **Mic** → verify speech stops immediately and **"Listening..."** appears.
3. Speak `"order two paneer biryani under 500"` with a short pause → verify live words appear without repeating, final sentence appears once, and it does not auto-send.
4. Click **Mic** again (or press **Send**) → verify listening stops cleanly.
5. Repeat with Hinglish (`"spicy veg khana 300 ke andar chahiye"`), and test denying mic permission to confirm the clear error message and that typing still works.
