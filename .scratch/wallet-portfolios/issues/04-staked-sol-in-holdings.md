# 04: Staked SOL in Holdings

**What to build:** Holdings includes a Wallet's native stake (stake accounts whose withdraw authority is the Wallet), with its USD value, so staked SOL counts towards totals. This also tests early the spec's open risk: whether the public RPC allows the stake-account lookup. See spec 1.1, story 13.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Native stake is shown per stake account and included in the Wallet's total
- [ ] A Venue-level test reads a recorded Wallet with native stake
- [ ] The result of the public-RPC check is recorded in this ticket. If it's blocked, stop and ask for a paid RPC key through the secure credentials form
