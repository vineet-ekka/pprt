# ADR-0001: TypeScript for the portfolio tracker

**Status:** Accepted
**Date:** 2026-12-07

## Context
The tracker starts with Drift and will add Jupiter Perps, Zeta and other Solana exchanges, each through its own adapter. The hardest part is matching each exchange's own maths for margin, liquidation price and P&L, and keeping up as exchanges change.

## Decision
Use TypeScript on Node throughout, with one adapter per exchange behind a shared interface (`discover`, `read`; originally sketched as `discover`, `fetch`, `health`; see ADR-0002 for why the Venue Status is not part of it, and ADR-0003 for why it is now a single `read`).

## Options considered
| | TypeScript | Python | Rust |
|---|---|---|---|
| Exchange toolkits | Best: official and first to update for most Solana exchanges | Partial (driftpy) | Thin on the client side |
| Prototype effort | Low | Medium | High |
| Adding exchanges | Easy: toolkits plus Anchor IDL tooling | Harder | Harder |
| Performance | Sufficient (network-bound) | Sufficient | Best, not needed |
| Web page | Same language | Separate | Separate |

## Consequences
- Easier: reusing official exchange maths, adding exchanges, one language end to end.
- Harder: in-depth analytics, which may later live in a separate Python service reading stored snapshots.
- Revisit: if a key exchange ships only a Python or Rust toolkit, run that adapter as a separate service.
