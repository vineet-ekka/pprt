# ADR-0003: A Venue finds and reads its Trading Accounts in one call

**Status:** Accepted
**Date:** 2026-12-07
**Supersedes:** the `discover`, `read` interface named in ADR-0001 and spec 1.1 ("Venue interface")

A Venue now has one operation, `read(wallet)`, which finds the Wallet's Trading Accounts and reads their contents together. The split into `discover` then `read(wallet, accounts)` had one caller, which always ran them back to back, and nothing stored what discovery found. It cost Holdings a second identical stake-account lookup on every refresh, and left a race: stake created between the two calls was dropped, and an account closed in between had to be special-cased. If a Venue (say a perpetuals exchange in spec 1.2) finds its Trading Accounts slowly, it caches that inside its own adapter rather than bringing back a separate step on the shared interface.
