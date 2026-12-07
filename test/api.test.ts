// Seam 1: the HTTP API, driven as the web page drives it, with fakes for RPC, prices and clock.
import { afterEach, describe, expect, it } from "vitest";
import { startTestServer, fakeRpc, fakePrices, fakeClock, type TestServer } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const SOL_MINT = "So11111111111111111111111111111111111111112";

let server: TestServer | undefined;
afterEach(async () => server?.close());

describe("POST /api/view", () => {
  it("returns a Wallet's SOL amount and USD value", async () => {
    server = await startTestServer({
      rpc: fakeRpc({ getBalance: { context: { slot: 100 }, value: 2_500_000_000 } }),
      prices: fakePrices({ [SOL_MINT]: 150 }),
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
                  assets: [{ symbol: "SOL", mint: SOL_MINT, amount: "2.5", decimals: 9, usdValue: 375 }],
                },
              ],
            },
          ],
          totalUsd: 375,
        },
      ],
    });
  });

  it("marks SOL as unpriced when the price service has no price", async () => {
    server = await startTestServer({
      rpc: fakeRpc({ getBalance: { context: { slot: 1 }, value: 1_000_000_000 } }),
      prices: fakePrices({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    const asset = res.body.wallets[0].venues[0].tradingAccounts[0].assets[0];
    expect(asset.usdValue).toBe("unpriced");
    expect(res.body.wallets[0].totalUsd).toBe(0);
  });

  it("reports the Venue as red when the RPC fails", async () => {
    server = await startTestServer({
      rpc: fakeRpc({ getBalance: new Error("boom") }),
      prices: fakePrices({}),
      clock: fakeClock(0),
    });
    const res = await server.post("/api/view", { wallets: [WALLET] });
    expect(res.status).toBe(200);
    expect(res.body.wallets[0].venues[0]).toMatchObject({ venue: "holdings", status: "red", tradingAccounts: [] });
  });

  it("rejects an address that is not Base58 of 32 bytes", async () => {
    server = await startTestServer({ rpc: fakeRpc({}), prices: fakePrices({}), clock: fakeClock(0) });
    const res = await server.post("/api/view", { wallets: ["not-a-wallet"] });
    expect(res.status).toBe(400);
  });

  it("serves the web page", async () => {
    server = await startTestServer({ rpc: fakeRpc({}), prices: fakePrices({}), clock: fakeClock(0) });
    const res = await fetch(server.url + "/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("<form");
  });
});
