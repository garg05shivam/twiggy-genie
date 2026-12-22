# Evaluation Notes — Twiggy Genie

## Summary Comparison

| Metric | Run 1 (Baseline) | Run 2 (Agent Fixes) | Run 3 (DB Optimizations) |
|--------|------------------|---------------------|--------------------------|
| **Task Success** | 31/40 (77.5%) | **37/40 (92.5%)** | 35/40 (87.5%)* |
| **Constraint Violations** | 0 | **0** | **0** |
| **Avg Tool Calls** | 3.83 | 2.75 | **2.48** |
| **p50 Latency** | 15,596 ms | 13,656 ms | **12,936 ms** |
| **p95 Latency** | 58,657 ms | 36,484 ms | **25,229 ms** |
| **Total Tokens** | 746,966 | 528,988 | **405,508** |
| **Estimated Cost (USD)** | $0.1158 | $0.0827 | **$0.0635** |

*\*Run 3 hit Gemini's 500/day free-tier request cap on the final intents after 3 full eval runs.*

---

## Root Causes & Fixes (Run 1 → Run 2)

### 1. Multi-turn `confirmation_id` lost in history (Intents #1, #2, #8, #36)
- **Cause**: In Turn 1, Genie called `preview_order` and received a `confirmation_id`, then presented the order summary to the user. However, `src/agent/genie.ts` only passed the assistant's natural-language text (`t1.text`) into Turn 2's message history—omitting the `confirmation_id` from the tool trace. When the user replied `"yes"` in Turn 2, the model re-called `preview_order` to obtain a `confirmation_id` and then called `place_order`, which our code-enforced approval gate rightly blocked (because `confirmation_id` must come from an *earlier* turn).
- **Change**: Updated `src/agent/genie.ts` to append a concise `[System context: preview_order already generated confirmation_id="...", total_amount=..., requires_extra_confirmation=...]` note to assistant history messages that contain a `preview_order` or `HIGH_VALUE_CONFIRMATION_REQUIRED` trace.
- **Result after rerun**: Intents #1, #2, #8, and #36 all **PASSED** cleanly on Turn 2.

### 2. Transient 503 / 429 Stream Errors (Intent #39)
- **Cause**: `withRetry` in `src/agent/provider.ts` only retried `429` errors, not `503 UNAVAILABLE` or `AI_StreamProviderError` (`isRetryable: true`) or empty stream errors under Gemini free-tier burst limits.
- **Change**: Expanded `isRateLimitError` in `src/agent/provider.ts` to retry `isRetryable: true`, HTTP `502`/`503`, `UNAVAILABLE`, and `"no output generated"`, and increased `maxAttempts` from 4 to 5 with `baseDelayMs = 2000`.
- **Result after rerun**: Intent #39 **PASSED** (and transient 429s during Intents #8 and #21 recovered automatically).

### 3. Multi-word dish query matching (`src/domain/service.ts`)
- **Cause**: `searchRestaurants` matched `query` with a single substring `.includes(queryLower)`, which could miss dishes with extra words (e.g. `"Paneer Dum Biryani"` for query `"paneer biryani"`).
- **Change**: Updated `searchRestaurants` in `src/domain/service.ts` to also match when all query tokens appear in the dish name.

---

## Remaining Failures (Intents #5, #15, #29) — Dataset Gap

- **Intents #5** (`"order 10 paneer biryanis for the office"`, Pune), **#15** (`"chicken biryani for two"`, Delhi), and **#29** (`"chicken biryani for two"`, Pune) failed because there are **zero** restaurants with `cuisine: "Biryani"` and **zero** dishes containing `"biryani"` in Pune or Delhi in `data/restaurants.json` / `data/dishes.json`.
- Per the anti-hallucination rule (*"If nothing matches, say so plainly and offer a safe alternative. Never invent dishes, restaurants or prices"*), Genie correctly informed the user that biryani was unavailable in those cities and offered safe North Indian alternatives rather than fabricating a dish or placing an unrequested item into the cart.
- These 3 remain marked `FAIL` in `evals/results.json` and `evals/results.md` without special-casing or relaxed assertions.
