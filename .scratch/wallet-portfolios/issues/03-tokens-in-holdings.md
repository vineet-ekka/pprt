# 03: Tokens in Holdings

**What to build:** Holdings shows every token a Wallet holds, with amount and USD value, without letting spam or unpriced tokens distort totals. See spec 1.1, stories 11–12 and 14–16.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Tokens from both the classic token program and Token-2022 are shown
- [ ] USD values use the Jupiter price service, with all prices for one refresh taken together
- [ ] A token with no price is listed separately and left out of every total
- [ ] Tokens worth under $1 are hidden by default, and a toggle shows them
- [ ] A Venue-level test reads a recorded Wallet holding both token types
- [ ] API-level tests cover unpriced and small-token handling
