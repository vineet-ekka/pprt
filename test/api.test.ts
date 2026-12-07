// Seam 1: the HTTP API, driven as the web page drives it, with fakes for the Chain, the Jupiter token lookup and the clock.
import { afterEach, describe, expect, it } from "vitest";
import { SOL_MINT, createHoldingsVenue } from "../src/venues/holdings.js";
import { createFakeVenue } from "../src/venues/fake.js";
import { encodeBase58 } from "../src/address.js";
import { FRESH_MS } from "../src/status.js";
import { startTestServer, fakeChain, fakeRpc, fakeTokens, fakeClock, type TestServer } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const WALLET_2 = "FWYdkG9FeeVWRjfKVi2n65BF74wy5CBo8v3tYqQjakf4";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
/** A distinct valid address: 32 bytes with byte 31 = n + 1. */
const fakeAddress = (n: number) => encodeBase58(Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? n + 1 : 7)));
const SPAM = "9qq4VMFiMG8FGYjJVktzLvUWmRKNE3psq8kpo138pump";

let server: TestServer | undefined;
afterEach(async () => server?.close());

const assetsOf = (body: any, i = 0) => body.wallets[i].venues[0].tradingAccounts[0].assets;

describe("POST /api/view", () => {
  it("returns a Wallet's SOL amount and USD value", async () => {
    server = await startTestServer({
      chain: fakeChain({ slot: 100, wallets: { [WALLET]: { lamports: 2_500_000_000 } } }),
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
                  id: "Wallet",
                  assets: [{ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "2.5", decimals: 9, usdValue: 375 }],
                },
              ],
              totalUsd: 375,
            },
          ],
          totalUsd: 375,
        },
      ],
      rejected: [],
      combined: {
        totalUsd: 375,
        venues: [{ venue: "holdings", totalUsd: 375 }],
        assets: [{ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "2.5", usdValue: 375 }],
      },
    });
  });

  it("values tokens and adds them to the total", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1_000_000_000, tokens: [{ mint: USDC, amount: "12500000", decimals: 6 }] } } }),
      tokens: fakeTokens({ [SOL_MINT]: 100, [USDC]: 1 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual({ symbol: null, name: null, mint: USDC, amount: "12.5", decimals: 6, usdValue: 12.5 });
    expect(res.body.wallets[0].totalUsd).toBe(112.5);
  });

  it("shows native stake per stake account and adds it to the total", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1_000_000_000, stakes: [{ address: "StakeA", lamports: 2_500_000_000 }, { address: "StakeB", lamports: 500_000_000 }] } } }),
      tokens: fakeTokens({ [SOL_MINT]: 100 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    const accounts = res.body.wallets[0].venues[0].tradingAccounts;
    expect(accounts.map((a: { kind: string; address: string }) => [a.kind, a.address])).toEqual([["wallet", WALLET], ["stake", "StakeA"], ["stake", "StakeB"]]);
    expect(accounts[1].assets).toEqual([expect.objectContaining({ symbol: "SOL", amount: "2.5", usdValue: 250 })]);
    expect(res.body.wallets[0].totalUsd).toBe(400);
  });

  it("names tokens Jupiter knows and leaves unknown ones unnamed", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1, tokens: [
          { mint: USDC, amount: "1000000", decimals: 6 },
          { mint: SPAM, amount: "1000000", decimals: 6 },
        ] } } }),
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
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1_000_000_000, tokens: [{ mint: SPAM, amount: "10000000000", decimals: 6 }] } } }),
      tokens: fakeTokens({ [SOL_MINT]: 100 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual(expect.objectContaining({ mint: SPAM, amount: "10000", usdValue: "unpriced" }));
    expect(res.body.wallets[0].totalUsd).toBe(100);
  });

  it("returns small tokens (hiding them is a display setting) and counts them in the total", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 0, tokens: [{ mint: BONK, amount: "100000", decimals: 5 }] } } }),
      tokens: fakeTokens({ [SOL_MINT]: 100, [BONK]: 0.25 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)).toContainEqual(expect.objectContaining({ mint: BONK, usdValue: 0.25 }));
    expect(res.body.wallets[0].totalUsd).toBe(0.25);
  });

  it("adds up a token held in several token accounts", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 0, tokens: [
          { mint: USDC, amount: "1000000", decimals: 6 },
          { mint: USDC, amount: "2500000", decimals: 6 },
        ] } } }),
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
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1, tokens: [{ mint: USDC, amount: "1", decimals: 6 }] }, [WALLET_2]: { lamports: 1, tokens: [{ mint: BONK, amount: "1", decimals: 5 }] } } }),
      tokens,
      clock: fakeClock(0),
    });
    await server.post("/api/view", { wallets: [WALLET, WALLET_2] });
    expect(tokens.calls).toHaveLength(1);
    expect([...tokens.calls[0]!].sort()).toEqual([SOL_MINT, USDC, BONK].sort());
  });

  it("shows an unknown total, not $0, when nothing is priced", async () => {
    server = await startTestServer({ chain: fakeChain({ wallets: { [WALLET]: { lamports: 1_000_000_000 } } }), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(assetsOf(res.body)[0].usdValue).toBe("unpriced");
    expect(res.body.wallets[0].totalUsd).toBeNull();
  });

  it("reports the Venue as red when the RPC fails", async () => {
    server = await startTestServer({
      chain: Object.assign(fakeChain({ wallets: { [WALLET]: { lamports: 1 } } }), { fail: new Error("boom") }),
      tokens: fakeTokens({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(res.body.wallets[0].venues[0]).toMatchObject({ venue: "holdings", status: "red", tradingAccounts: [] });
  });

});

describe("POST /api/view address checks", () => {
  const wallet = (body: any) => body.wallets.map((w: any) => w.wallet);
  const twoWallets = () =>
    fakeChain({ wallets: { [WALLET]: { lamports: 1 }, [WALLET_2]: { lamports: 1 } } });

  it("accepts addresses separated by commas, spaces or new lines", async () => {
    server = await startTestServer({ chain: twoWallets(), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { input: ` ${WALLET},\n\t${WALLET_2}  ` });
    expect(res.status).toBe(200);
    expect(wallet(res.body)).toEqual([WALLET, WALLET_2]);
    expect(res.body.rejected).toEqual([]);
  });

  it("removes duplicates", async () => {
    server = await startTestServer({ chain: twoWallets(), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: [WALLET, WALLET_2, WALLET, `${WALLET} ${WALLET_2}`] });
    expect(wallet(res.body)).toEqual([WALLET, WALLET_2]);
  });

  it("shows an invalid address with its reason and still loads the valid ones", async () => {
    server = await startTestServer({ chain: twoWallets(), tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { input: `${WALLET} not-a-wallet 0OIl ${WALLET.slice(0, 20)}` });
    expect(res.status).toBe(200);
    expect(wallet(res.body)).toEqual([WALLET]);
    expect(res.body.rejected).toEqual([
      { address: "not-a-wallet", reason: expect.stringMatching(/not.*Base58/i) },
      { address: "0OIl", reason: expect.stringMatching(/not.*Base58/i) },
      { address: WALLET.slice(0, 20), reason: expect.stringMatching(/32 bytes/) },
    ]);
  });

  it("keeps a Wallet with no balance and no history, with a warning", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 0, history: false }, [WALLET_2]: { lamports: 0 } } }),
      tokens: fakeTokens({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET, WALLET_2] });
    expect(wallet(res.body)).toEqual([WALLET, WALLET_2]);
    expect(res.body.wallets[0].warning).toMatch(/no balance and no history/i);
    expect(res.body.wallets[1].warning).toBeUndefined();
  });

  it("replaces a token account address with its owning Wallet, with a note", async () => {
    const TOKEN_ACCOUNT = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1 } }, accounts: { [TOKEN_ACCOUNT]: { kind: "token-account", wallet: WALLET } } }),
      tokens: fakeTokens({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [TOKEN_ACCOUNT, WALLET] });
    expect(wallet(res.body)).toEqual([WALLET]);
    expect(res.body.wallets[0].note).toMatch(new RegExp(`token account ${TOKEN_ACCOUNT}.*replaced`, "i"));
  });

  it("rejects any other non-Wallet address with an explanation", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1 } }, accounts: { [USDC]: { kind: "mint" }, [BONK]: { kind: "program-owned", owner: "BPFLoaderUpgradeab1e11111111111111111111111" }, [SPAM]: { kind: "nonce" } } }),
      tokens: fakeTokens({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { input: `${USDC} ${BONK} ${SPAM} ${WALLET}` });
    expect(wallet(res.body)).toEqual([WALLET]);
    expect(res.body.rejected).toEqual([
      { address: USDC, reason: expect.stringMatching(/token mint.*not a Wallet/i) },
      { address: BONK, reason: expect.stringMatching(/owned by program BPFLoader.*not a Wallet/i) },
      { address: SPAM, reason: expect.stringMatching(/nonce account, not a Wallet/i) },
    ]);
  });

  it("refuses more than 20 Wallets with a clear message", async () => {
    server = await startTestServer({ chain: fakeChain({ wallets: { [WALLET]: { lamports: 1 } } }), tokens: fakeTokens({}), clock: fakeClock(0) });
    const many = Array.from({ length: 21 }, (_, i) => fakeAddress(i));
    const res = await server.post("/api/view", { wallets: many });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/21 Wallets.*at most 20/i);
    const ok = await server.post("/api/view", { wallets: many.slice(0, 20) });
    expect(ok.status).toBe(200);
    expect(ok.body.wallets).toHaveLength(20);
  });

  it("refuses a request with no addresses", async () => {
    server = await startTestServer({ chain: fakeChain({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    expect((await server.post("/api/view", { input: " ,\n " })).status).toBe(400);
  });

  it("serves the web page with a toggle for small tokens", async () => {
    server = await startTestServer({ chain: fakeChain({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    const html = await (await fetch(server.url + "/")).text();
    expect(html).toContain("<form");
    expect(html).toContain('id="show-small"');
  });
});

describe("POST /api/view views, labels and Trading Accounts", () => {
  const perps = () =>
    createFakeVenue({
      name: "fake-perps",
      accounts: {
        [WALLET]: [
          { address: fakeAddress(100), kind: "trading", id: "subaccount 0", assets: [{ symbol: "USDC", name: "USD Coin", mint: USDC, amount: "50", decimals: 6 }] },
          { address: fakeAddress(102), kind: "trading", id: "subaccount 2", assets: [{ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "1", decimals: 9 }] },
        ],
        [WALLET_2]: [
          { address: fakeAddress(200), kind: "trading", id: "subaccount 0", assets: [{ symbol: "USDC", name: "USD Coin", mint: USDC, amount: "25", decimals: 6 }] },
        ],
      },
    });
  const deps = () => ({
    chain: fakeChain({ wallets: { [WALLET]: { lamports: 2_000_000_000, tokens: [{ mint: USDC, amount: "10000000", decimals: 6 }] }, [WALLET_2]: { lamports: 1_000_000_000 } } }),
    tokens: fakeTokens({ [SOL_MINT]: 100, [USDC]: 1 }),
    clock: fakeClock(0),
  });

  it("shows each Wallet broken down by Venue, with Trading Account identifiers", async () => {
    server = await startTestServer({ ...deps(), venues: [createHoldingsVenue({ chain: deps().chain }), perps()] });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    const [holdings, fake] = res.body.wallets[0].venues;
    expect(holdings).toMatchObject({ venue: "holdings", totalUsd: 210 });
    expect(fake).toMatchObject({ venue: "fake-perps", status: "green", totalUsd: 150 });
    expect(fake.tradingAccounts.map((a: any) => [a.id, a.address])).toEqual([
      ["subaccount 0", fakeAddress(100)],
      ["subaccount 2", fakeAddress(102)],
    ]);
    expect(res.body.wallets[0].totalUsd).toBe(360);
  });

  it("combines two Wallets across Holdings and the fake Venue, per Venue and per asset", async () => {
    server = await startTestServer({ ...deps(), venues: [createHoldingsVenue({ chain: deps().chain }), perps()] });
    const res = await server.post("/api/view", { wallets: [WALLET, WALLET_2] });
    expect(res.body.combined).toEqual({
      totalUsd: 485,
      venues: [
        { venue: "holdings", totalUsd: 310 },
        { venue: "fake-perps", totalUsd: 175 },
      ],
      assets: [
        { mint: SOL_MINT, symbol: "SOL", name: "Solana", amount: "4", usdValue: 400 },
        { mint: USDC, symbol: "USDC", name: "USD Coin", amount: "85", usdValue: 85 },
      ],
    });
  });

  it("keeps unpriced assets out of combined totals and shows them separately", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 0, tokens: [{ mint: SPAM, amount: "1000000", decimals: 6 }] }, [WALLET_2]: { lamports: 0, tokens: [{ mint: SPAM, amount: "2000000", decimals: 6 }] } } }),
      tokens: fakeTokens({ [SOL_MINT]: 100 }),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET, WALLET_2] });
    expect(res.body.combined.totalUsd).toBe(0);
    expect(res.body.combined.assets).toContainEqual({ mint: SPAM, symbol: null, name: null, amount: "3", usdValue: "unpriced" });
  });

  it("carries a label for each Wallet", async () => {
    server = await startTestServer(deps());
    const res = await server.post("/api/view", { wallets: [WALLET, WALLET_2], labels: { [WALLET]: " Treasury " } });
    expect(res.body.wallets[0].label).toBe("Treasury");
    expect(res.body.wallets[1].label).toBeUndefined();
  });

  it("refuses labels that are not text", async () => {
    server = await startTestServer(deps());
    expect((await server.post("/api/view", { wallets: [WALLET], labels: { [WALLET]: 3 } })).status).toBe(400);
  });

  it("streams results Wallet by Wallet, so a slow Wallet doesn't hold up the rest", async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const chain = deps().chain;
    server = await startTestServer({
      ...deps(),
      chain: {
        ...chain,
        async balance(wallet) {
          if (wallet === WALLET) await slow;
          return chain.balance(wallet);
        },
      },
    });
    const res = await fetch(server.url + "/api/view/stream", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallets: [WALLET, WALLET_2], labels: { [WALLET_2]: "Trading" } }),
    });
    expect(res.headers.get("content-type")).toMatch(/ndjson/);
    const lines = readLines(res.body!);
    expect(await lines.next()).toMatchObject({ value: { type: "start", wallets: [WALLET, WALLET_2], rejected: [] } });
    expect(await lines.next()).toMatchObject({ value: { type: "wallet", wallet: { wallet: WALLET_2, label: "Trading", totalUsd: 100 } } });
    release();
    expect(await lines.next()).toMatchObject({ value: { type: "wallet", wallet: { wallet: WALLET, totalUsd: 210 } } });
    expect(await lines.next()).toMatchObject({ value: { type: "done", combined: { totalUsd: 310 } } });
    expect((await lines.next()).done).toBe(true);
  });

  it("streams an error line for bad input", async () => {
    server = await startTestServer(deps());
    const res = await fetch(server.url + "/api/view/stream", { method: "POST", body: JSON.stringify({ input: "" }) });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least one/i);
  });
});

async function* readLines(body: ReadableStream<Uint8Array>) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line) yield JSON.parse(line);
    }
  }
}

describe("POST /api/view when the token lookup fails", () => {
  it("shows assets as unpriced instead of failing", async () => {
    server = await startTestServer({
      chain: fakeChain({ wallets: { [WALLET]: { lamports: 1_000_000_000 } } }),
      tokens: { getTokenInfo: async () => { throw new Error("jupiter down"); } },
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(assetsOf(res.body)[0].usdValue).toBe("unpriced");
    expect(res.body.combined.totalUsd).toBeNull();
  });
});

describe("POST /api/view Venue Status", () => {
  const perps = (opts: Partial<Parameters<typeof createFakeVenue>[0]> = {}) =>
    createFakeVenue({
      accounts: { [WALLET]: [{ address: fakeAddress(100), kind: "trading", id: "subaccount 0", assets: [] }] },
      ...opts,
    });
  const venueOf = (body: any, name: string) => body.wallets[0].venues.find((v: any) => v.venue === name);

  it("is green when just fetched and the RPC is near the chain tip", async () => {
    const chain = fakeChain({ slot: 1_000, tip: 1_150, wallets: { [WALLET]: { lamports: 1 } } });
    server = await startTestServer({ chain, tokens: fakeTokens({}), clock: fakeClock(0), venues: [createHoldingsVenue({ chain }), perps({ slot: 1_100 })] });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(venueOf(res.body, "holdings")).toMatchObject({ status: "green", slot: 1_000, fetchedAt: 0 });
    expect(venueOf(res.body, "fake-perps")).toMatchObject({ status: "green", slot: 1_100 });
  });

  it("is yellow when the RPC lags more than about 150 slots behind the chain tip", async () => {
    const chain = fakeChain({ slot: 1_000, tip: 1_151, wallets: { [WALLET]: { lamports: 1 } } });
    server = await startTestServer({ chain, tokens: fakeTokens({}), clock: fakeClock(0), venues: [createHoldingsVenue({ chain }), perps({ slot: 1_151 })] });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(venueOf(res.body, "holdings").status).toBe("yellow");
    expect(venueOf(res.body, "fake-perps").status).toBe("green");
  });

  it("is yellow when the chain tip can't be read", async () => {
    const chain = fakeChain({ tip: new Error("getSlot down"), wallets: { [WALLET]: { lamports: 1 } } });
    server = await startTestServer({ chain, tokens: fakeTokens({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(venueOf(res.body, "holdings").status).toBe("yellow");
  });

  it("is yellow when the data is 60 seconds old or more by the time it is sent", async () => {
    const clock = fakeClock(10_000);
    const chain = fakeChain({ wallets: { [WALLET]: { lamports: 1 } } });
    const slow = perps({ name: "slow", onRead: () => clock.advance(60_000) });
    server = await startTestServer({ chain, tokens: fakeTokens({}), clock, venues: [slow] });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(venueOf(res.body, "slow")).toMatchObject({ status: "yellow", fetchedAt: 10_000 });
  });

  it("is red for a failing Venue while the other Venues still show their data", async () => {
    const chain = fakeChain({ wallets: { [WALLET]: { lamports: 2_000_000_000 } } });
    server = await startTestServer({
      chain,
      tokens: fakeTokens({ [SOL_MINT]: 100 }),
      clock: fakeClock(5),
      venues: [createHoldingsVenue({ chain }), perps({ fail: new Error("venue down") })],
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(venueOf(res.body, "fake-perps")).toMatchObject({ status: "red", slot: null, fetchedAt: 5, tradingAccounts: [], error: "venue down" });
    expect(venueOf(res.body, "holdings")).toMatchObject({ status: "green", totalUsd: 200 });
    expect(res.body.wallets[0].totalUsd).toBe(200);
  });

  it("reports the same colours on the streaming endpoint", async () => {
    const chain = fakeChain({ slot: 1_000, tip: 2_000, wallets: { [WALLET]: { lamports: 1 } } });
    server = await startTestServer({ chain, tokens: fakeTokens({}), clock: fakeClock(0), venues: [createHoldingsVenue({ chain }), perps({ fail: new Error("x") })] });
    const res = await fetch(server.url + "/api/view/stream", { method: "POST", body: JSON.stringify({ wallets: [WALLET] }) });
    const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    const wallet = lines.find((l) => l.type === "wallet").wallet;
    expect(wallet.venues.map((v: any) => v.status)).toEqual(["yellow", "red"]);
  });
});

describe("web page freshness", () => {
  it("has a refresh button, shows when data was updated and refreshes every 30 seconds", async () => {
    server = await startTestServer({ chain: fakeChain({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    const html = await (await fetch(server.url + "/")).text();
    expect(html).toContain('id="refresh"');
    expect(html).toContain("updated");
    expect(html).toContain("30_000");
  });

  it("is given the server's freshness limit rather than keeping its own", async () => {
    server = await startTestServer({ chain: fakeChain({}), tokens: fakeTokens({}), clock: fakeClock(0) });
    const html = await (await fetch(server.url + "/")).text();
    expect(html).toContain(`const FRESH_MS = ${FRESH_MS};`);
    expect(html).not.toContain("__FRESH_MS__");
  });
});
