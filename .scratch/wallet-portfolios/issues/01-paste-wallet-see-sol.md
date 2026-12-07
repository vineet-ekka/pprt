# 01: Paste a Wallet, see its SOL

**What to build:** a visitor pastes one Wallet address on a basic web page and sees its SOL balance and USD value. This is the first working slice: it sets up the single Node server (API plus page), the Venue interface with Holdings as the first Venue (SOL only for now), and the test setup the later tickets build on. See spec 1.1, `.scratch/wallet-portfolios/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Pasting a valid Wallet shows its SOL amount and USD value
- [ ] The Venue interface exists (discover Trading Accounts, read them into the shared result format, report Venue Status), and Holdings implements it for SOL
- [ ] The Solana RPC, the price service and the clock sit behind interfaces, with fakes used by tests
- [ ] An API-level test (seam 1) covers the Wallet-to-SOL path using the fakes
- [ ] A Venue-level test (seam 2) reads SOL from a recorded mainnet RPC response
- [ ] An optional live check, run only on demand, reads a known Wallet from mainnet
- [ ] `RPC_URL` configures the RPC; the README notes `NODE_USE_ENV_PROXY=1` for the cloud sandbox
