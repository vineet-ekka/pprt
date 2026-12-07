// Seam 1: the HTTP API, driven as the web page drives it, with fakes for the RPC, the Jupiter token lookup and the clock.
import { afterEach, describe, expect, it } from "vitest";
import { SOL_MINT } from "../src/venues/holdings.js";
import { startTestServer, fakeRpc, walletRpc, byWalletRpc, fakeTokens, fakeClock, type TestServer } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const WALLET_2 = "FWYdkG9FeeVWRjfKVi2n65BF74wy5CBo8v3tYqQjakf4";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const SPAM = "9qq4VMFiMG8FGYjJVktzLvUWmRKNE3psq8kpo138pump";

let server: TestServer | undefined;
afterEach(async () => server?.close());

const assetsOf = (body: any, i = 0) => body.wallets[i].venues[0].tradingAccounts[0].assets;

describe("POST /api/view", () => {
  it("returns a Wallet's SOL amount and USD value", async () => {
    server = await startTestServer({
      rpc: walletRpc({ slot: 100, lamports: 2_500_000_000 }),
      tokens: fakeTokens({ [SOL_MINT]: 150 }),
      clock: fakeClock(1_700_000_000_000),
    });

    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      wallets: [
        {
          wallet: WALLET,
          venues: [
            {
              venue: "holdings",
              status: "green",
              slot: 100,
              fetchedAt: 1_700_000_000_000,
              tradingAccounts: [
                {
                  address: WALLET,
                  kind: "wallet",
                  assets: [{ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "2.5", decimals: 9, usdValue: 375 }],
                },
              ],
            },
          ],
          totalUsd: 375,
        },
      ],
    });
  });

  it("values tokens and adds them to the total", async () => {
    server = await startTestServer({
      rpc: walletRpc({ lamports: 1_000_000_000, tokens: [{ mint: USDC, amount: "12500000", decimals: 6 }] }),
      tokens: fakeTokens({ [SOL_MINT]: 100, [USDC]: 1 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual({ symbol: null, name: null, mint: USDC, amount: "12.5", decimals: 6, usdValue: 12.5 });
    expect(res.body.wallets[0].totalUsd).toBe(112.5);
  });

  it("names tokens Jupiter knows and leaves unknown ones unnamed", async () => {
    server = await startTestServer({
      rpc: walletRpc({
        lamports: 1,
        tokens: [
          { mint: USDC, amount: "1000000", decimals: 6 },
          { mint: SPAM, amount: "1000000", decimals: 6 },
        ],
      }),
      tokens: fakeTokens({ [USDC]: 1 }, { [USDC]: { symbol: "USDC", name: "USD Coin" }, [SOL_MINT]: { symbol: "WSOL", name: "Wrapped SOL" } }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    const assets = assetsOf(res.body);
    expect(assets).toContainEqual(expect.objectContaining({ mint: USDC, symbol: "USDC", name: "USD Coin" }));
    expect(assets).toContainEqual(expect.objectContaining({ mint: SPAM, symbol: null, name: null }));
    // SOL keeps its own name rather than the wrapped-SOL token's.
    expect(assets[0]).toMatchObject({ mint: SOL_MINT, symbol: "SOL", name: "Solana" });
  });

  it("lists unpriced tokens but leaves them out of the total", async () => {
    server = await startTestServer({
      rpc: walletRpc({ lamports: 1_000_000_000, tokens: [{ mint: SPAM, amount: "10000000000", decimals: 6 }] }),
      tokens: fakeTokens({ [SOL_MINT]: 100 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual(expect.objectContaining({ mint: SPAM, amount: "10000", usdValue: "unpriced" }));
    expect(res.body.wallets[0].totalUsd).toBe(100);
  });

  it("returns small tokens (hiding them is a display setting) and counts them in the total", async () => {
    server = await startTestServer({
      rpc: walletRpc({ lamports: 0, tokens: [{ mint: BONK, amount: "100000", decimals: 5 }] }),
      tokens: fakeTokens({ [SOL_MINT]: 100, [BONK]: 0.25 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual(expect.objectContaining({ mint: BONK, usdValue: 0.25 }));
    expect(res.body.wallets[0].totalUsd).toBe(0.25);
  });

  it("adds up a token held in several token accounts", async () => {
    server = await startTestServer({
      rpc: walletRpc({
        lamports: 0,
        tokens: [
          { mint: USDC, amount: "1000000", decimals: 6 },
          { mint: USDC, amount: "2500000", decimals: 6 },
        ],
      }),
      tokens: fakeTokens({ [USDC]: 1 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body).filter((a: any) => a.mint === USDC)).toEqual([
      { symbol: null, name: null, mint: USDC, amount: "3.5", decimals: 6, usdValue: 3.5 },
    ]);
  });

  it("takes all prices for one refresh together", async () => {
    const tokens = fakeTokens({ [SOL_MINT]: 100, [USDC]: 1, [BONK]: 0.01 });
    server = await startTestServer({
      rpc: byWalletRpc({
        [WALLET]: walletRpc({ lamports: 1, tokens: [{ mint: USDC, amount: "1", decimals: 6 }] }),
        [WALLET_2]: walletRpc({ lamports: 1, tokens: [{ mint: BONK, amount: "1", decimals: 5 }] }),
      }),
      tokens,
      clock: fakeClock(0),
    });
    await server.post("/api/view", { wallets: [WALLET, WALLET_2] });
    expect(tokens.calls).toHaveLength(1);
    expect([...tokens.calls[0]!].sort()).toEqual([SOL_MINT, USDC, BONK].sort());
  });

  it("shows an unknown total, not $0, when nothing is priced", async () => {
    server = await startTestServer({ rpc: walletRpc({ lamports: 1_000_000_000 }), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)[0].usdValue).toBe("unpriced");
    expect(res.body.wallets[0].totalUsd).toBeNull();
  });

  it("reports the Venue as red when the RPC fails", async () => {
    server = await startTestServer({
      rpc: fakeRpc({ getBalance: new Error("boom"), getTokenAccountsByOwner: new Error("boom") }),
      tokens: fakeTokens({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(res.body.wallets[0].venues[0]).toMatchObject({ venue: "holdings", status: "red", tradingAccounts: [] });
  });

  it("rejects an address that is not Base58 of 32 bytes", async () => {
    server = await startTestServer({ rpc: fakeRpc({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: ["not-a-wallet"] });
    expect(res.status).toBe(400);
  });

  it("serves the web page with a toggle for small tokens", async () => {
    server = await startTestServer({ rpc: fakeRpc({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    const html = await (await fetch(server.url + "/")).text();
    expect(html).toContain("<form");
    expect(html).toContain('id="show-small"');
  });
});
