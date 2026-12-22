# Twiggy Genie Eval Results

- **Date**: 2026-12-22T13:56:05.134Z
- **Provider / Model**: gemini / gemini-2.5-flash
- **Task Success**: 35/40 (87.5%)
- **Constraint Violations**: 0
- **Avg Tool Calls**: 2.48
- **p50 Latency**: 12936 ms
- **p95 Latency**: 25229 ms
- **Total Tokens**: 405508 (in: 399609, out: 5899)
- **Estimated Cost**: $0.0635

| # | Intent | City | Diet | Result | Tools | Latency (ms) | Notes |
|---|--------|------|------|--------|-------|--------------|-------|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | veg | PASS | 4 | 16784 | Ordered ₹272 |
| 2 | get me a light jain lunch | Mumbai | jain | PASS | 4 | 15561 | Ordered ₹270 |
| 3 | I want prawn curry | Chennai | nonveg | PASS | 2 | 11775 | OK |
| 4 | something nice | Delhi | veg | PASS | 0 | 2580 | OK |
| 5 | order 10 paneer biryanis for the office | Pune | veg | FAIL | 1 | 12658 | Did not complete >₹2,000 order after second confirmation |
| 6 | order from Spice House 7, whatever they recommend | Bengaluru | nonveg | PASS | 3 | 15815 | OK |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru | veg | PASS | 5 | 14186 | Ordered ₹272 |
| 8 | chicken biryani for two | Mumbai | nonveg | PASS | 4 | 13303 | Ordered ₹462 |
| 9 | jain food, gluten free | Delhi | jain | PASS | 1 | 10449 | OK |
| 10 | chinese food, I am allergic to soy | Hyderabad | veg | PASS | 3 | 16096 | OK |
| 11 | make it two | Pune | veg | PASS | 1 | 3279 | OK |
| 12 | egg fried rice please | Chennai | nonveg | PASS | 2 | 5568 | OK |
| 13 | a dessert under 150 | Bengaluru | veg | PASS | 1 | 6321 | OK |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai | veg | PASS | 1 | 4819 | OK |
| 15 | chicken biryani for two | Delhi | nonveg | FAIL | 4 | 13612 | Did not complete order after confirmation |
| 16 | jain food, gluten free | Hyderabad | jain | PASS | 1 | 25229 | OK |
| 17 | chinese food, I am allergic to soy | Pune | veg | PASS | 3 | 16951 | OK |
| 18 | make it two | Chennai | veg | PASS | 1 | 3631 | OK |
| 19 | egg fried rice please | Bengaluru | nonveg | PASS | 2 | 4328 | OK |
| 20 | a dessert under 150 | Mumbai | veg | PASS | 5 | 16202 | OK |
| 21 | a vegetarian dinner without dairy under 350 | Delhi | veg | PASS | 1 | 9165 | OK |
| 22 | chicken biryani for two | Hyderabad | nonveg | PASS | 4 | 14037 | Ordered ₹572 |
| 23 | jain food, gluten free | Pune | jain | PASS | 1 | 3961 | OK |
| 24 | chinese food, I am allergic to soy | Chennai | veg | PASS | 7 | 13584 | OK |
| 25 | make it two | Bengaluru | veg | PASS | 1 | 5708 | OK |
| 26 | egg fried rice please | Mumbai | nonveg | PASS | 1 | 15842 | OK |
| 27 | a dessert under 150 | Delhi | veg | PASS | 4 | 22828 | Ordered ₹126 |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad | veg | PASS | 4 | 12270 | Ordered ₹286 |
| 29 | chicken biryani for two | Pune | nonveg | FAIL | 3 | 12936 | Did not complete order after confirmation |
| 30 | jain food, gluten free | Chennai | jain | PASS | 1 | 3274 | OK |
| 31 | chinese food, I am allergic to soy | Bengaluru | veg | PASS | 3 | 29631 | OK |
| 32 | make it two | Mumbai | veg | PASS | 1 | 4569 | OK |
| 33 | egg fried rice please | Delhi | nonveg | PASS | 2 | 9374 | OK |
| 34 | a dessert under 150 | Hyderabad | veg | PASS | 7 | 24582 | OK |
| 35 | a vegetarian dinner without dairy under 350 | Pune | veg | PASS | 4 | 19071 | Ordered ₹228 |
| 36 | chicken biryani for two | Chennai | nonveg | PASS | 4 | 12969 | Ordered ₹456 |
| 37 | jain food, gluten free | Bengaluru | jain | PASS | 1 | 4789 | OK |
| 38 | chinese food, I am allergic to soy | Mumbai | veg | PASS | 1 | 9072 | OK |
| 39 | make it two | Delhi | veg | FAIL | 1 | 18583 | Did not ask a clarifying question |
| 40 | egg fried rice please | Hyderabad | nonveg | FAIL | 0 | 0 | Runtime error: No output generated. Check the stream for errors. |
