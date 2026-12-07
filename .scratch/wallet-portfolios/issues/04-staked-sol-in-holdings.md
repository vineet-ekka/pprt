# 04: Staked SOL in Holdings

**What to build:** Holdings includes a Wallet's native stake (stake accounts whose withdraw authority is the Wallet), with its USD value, so staked SOL counts towards totals. This also tests early the spec's open risk: whether the public RPC allows the stake-account lookup. See spec 1.1, story 13.

**Blocked by:** 01

**Status:** done

- [x] Native stake is shown per stake account and included in the Wallet's total
- [x] A Venue-level test reads a recorded Wallet with native stake
- [x] The result of the public-RPC check is recorded in this ticket. If it's blocked, stop and ask for a paid RPC key through the secure credentials form

## Comments

Public-RPC check: not blocked. On 2026-12-07 the public endpoint (`api.mainnet-beta.solana.com`) answered `getProgramAccounts` on the Stake program with a `memcmp` filter on the withdraw authority (offset 44), `jsonParsed`, `withContext`, in well under a second, for both a Wallet with stake and Wallets without. No paid RPC key needed. Recorded in `test/fixtures/holdings/stake.json`.
