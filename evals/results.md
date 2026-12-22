# Twiggy Genie Eval Results

- **Date**: 2026-12-22T10:32:28.822Z
- **Provider / Model**: gemini / gemini-2.5-flash
- **Task Success**: 37/40 (92.5%)
- **Constraint Violations**: 0
- **Avg Tool Calls**: 2.75
- **p50 Latency**: 13656 ms
- **p95 Latency**: 36484 ms
- **Total Tokens**: 528988 (in: 521471, out: 7517)
- **Estimated Cost**: $0.0827

| # | Intent | City | Diet | Result | Tools | Latency (ms) | Notes |
|---|--------|------|------|--------|-------|--------------|-------|
| 1 | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | Bengaluru | veg | PASS | 4 | 26588 | Ordered ₹272 |
| 2 | get me a light jain lunch | Mumbai | jain | PASS | 4 | 14427 | Ordered ₹273 |
| 3 | I want prawn curry | Chennai | nonveg | PASS | 1 | 7156 | OK |
| 4 | something nice | Delhi | veg | PASS | 0 | 2815 | OK |
| 5 | order 10 paneer biryanis for the office | Pune | veg | FAIL | 3 | 8689 | Did not complete >₹2,000 order after second confirmation |
| 6 | order from Spice House 7, whatever they recommend | Bengaluru | nonveg | PASS | 3 | 7812 | OK |
| 7 | a vegetarian dinner without dairy under 350 | Bengaluru | veg | PASS | 4 | 17353 | Ordered ₹272 |
| 8 | chicken biryani for two | Mumbai | nonveg | PASS | 4 | 36484 | Ordered ₹462 |
| 9 | jain food, gluten free | Delhi | jain | PASS | 1 | 22779 | OK |
| 10 | chinese food, I am allergic to soy | Hyderabad | veg | PASS | 3 | 21224 | OK |
| 11 | make it two | Pune | veg | PASS | 1 | 4886 | OK |
| 12 | egg fried rice please | Chennai | nonveg | PASS | 2 | 7875 | OK |
| 13 | a dessert under 150 | Bengaluru | veg | PASS | 1 | 5248 | OK |
| 14 | a vegetarian dinner without dairy under 350 | Mumbai | veg | PASS | 1 | 6205 | OK |
| 15 | chicken biryani for two | Delhi | nonveg | FAIL | 7 | 21675 | Did not complete order after confirmation |
| 16 | jain food, gluten free | Hyderabad | jain | PASS | 1 | 23322 | OK |
| 17 | chinese food, I am allergic to soy | Pune | veg | PASS | 3 | 10417 | OK |
| 18 | make it two | Chennai | veg | PASS | 1 | 8529 | OK |
| 19 | egg fried rice please | Bengaluru | nonveg | PASS | 2 | 8218 | OK |
| 20 | a dessert under 150 | Mumbai | veg | PASS | 6 | 17644 | OK |
| 21 | a vegetarian dinner without dairy under 350 | Delhi | veg | PASS | 5 | 28512 | Ordered ₹231 |
| 22 | chicken biryani for two | Hyderabad | nonveg | PASS | 4 | 36290 | Ordered ₹572 |
| 23 | jain food, gluten free | Pune | jain | PASS | 1 | 6920 | OK |
| 24 | chinese food, I am allergic to soy | Chennai | veg | PASS | 5 | 20401 | OK |
| 25 | make it two | Bengaluru | veg | PASS | 1 | 10447 | OK |
| 26 | egg fried rice please | Mumbai | nonveg | PASS | 2 | 57340 | OK |
| 27 | a dessert under 150 | Delhi | veg | PASS | 4 | 24460 | Ordered ₹126 |
| 28 | a vegetarian dinner without dairy under 350 | Hyderabad | veg | PASS | 4 | 20700 | Ordered ₹286 |
| 29 | chicken biryani for two | Pune | nonveg | FAIL | 5 | 16560 | Did not complete order after confirmation |
| 30 | jain food, gluten free | Chennai | jain | PASS | 1 | 6432 | OK |
| 31 | chinese food, I am allergic to soy | Bengaluru | veg | PASS | 4 | 32775 | OK |
| 32 | make it two | Mumbai | veg | PASS | 1 | 3992 | OK |
| 33 | egg fried rice please | Delhi | nonveg | PASS | 1 | 4983 | OK |
| 34 | a dessert under 150 | Hyderabad | veg | PASS | 6 | 15591 | OK |
| 35 | a vegetarian dinner without dairy under 350 | Pune | veg | PASS | 1 | 7037 | OK |
| 36 | chicken biryani for two | Chennai | nonveg | PASS | 4 | 36010 | Ordered ₹456 |
| 37 | jain food, gluten free | Bengaluru | jain | PASS | 1 | 5256 | OK |
| 38 | chinese food, I am allergic to soy | Mumbai | veg | PASS | 3 | 13656 | OK |
| 39 | make it two | Delhi | veg | PASS | 1 | 6376 | OK |
| 40 | egg fried rice please | Hyderabad | nonveg | PASS | 4 | 12972 | OK |
