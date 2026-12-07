# Solana portfolio prototype

Paste one or more Solana Wallet addresses and see what they hold across supported Venues, without connecting a wallet. Spec and tickets: `.scratch/wallet-portfolios/`. Glossary: `CONTEXT.md`. Decisions: `docs/adr/`.

## Setup

Requires Node 22 or later. Settings can go in a `.env` file (copy `.env.example`).

```bash
npm install
RPC_URL=https://api.mainnet-beta.solana.com npm run dev
```

Then open http://localhost:3000. `RPC_URL` picks the Solana RPC (defaults to the public mainnet one); `PORT` picks the port. Token names and prices come from Jupiter, which works without a key at a low rate limit; set `JUPITER_API_KEY` (free at https://developers.jup.ag/portal) to raise it. Set `FAKE_VENUE=1` to add a made-up second Venue with Trading Accounts, for trying the combined view.

**Cloud sandbox:** outbound traffic goes through a proxy, and Node's `fetch` ignores it unless you set `NODE_USE_ENV_PROXY=1`:

```bash
NODE_USE_ENV_PROXY=1 npm run dev
```

## Tests

- `npm test`: API tests (fake RPC, prices and clock) and Venue tests (recorded mainnet responses in `test/fixtures/`).
- Optional live check against mainnet: `LIVE=1 NODE_USE_ENV_PROXY=1 npx vitest run test/live.test.ts`
- `npm run typecheck`
