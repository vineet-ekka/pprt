// Seam 1: saving and changing Portfolios through the HTTP API, as the web page does.
import { afterEach, describe, expect, it } from "vitest";
import { encodeBase58 } from "../src/address.js";
import { TOKEN_PROGRAM } from "../src/venues/holdings.js";
import { openPortfolioStore } from "../src/portfolios.js";
import { startTestServer, walletRpc, byWalletRpc, accountRpc, fakeTokens, fakeClock, type TestServer } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const WALLET_2 = "FWYdkG9FeeVWRjfKVi2n65BF74wy5CBo8v3tYqQjakf4";
const TOKEN_ACCOUNT = encodeBase58(Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? 9 : 3)));
const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

let server: TestServer | undefined;
afterEach(async () => server?.close());

const wallets = byWalletRpc({
  [WALLET]: walletRpc({ lamports: 1 }),
  [WALLET_2]: walletRpc({ lamports: 1 }),
  [TOKEN_ACCOUNT]: accountRpc({ owner: TOKEN_PROGRAM, parsed: { type: "account", info: { owner: WALLET_2, mint: MINT } } }),
  [MINT]: accountRpc({ owner: TOKEN_PROGRAM, parsed: { type: "mint", info: {} } }),
});

async function start(store = openPortfolioStore(":memory:")) {
  server = await startTestServer({ rpc: wallets, tokens: fakeTokens({}), clock: fakeClock(0), portfolios: store });
  return server;
}

async function save(body: unknown = { name: "Funds", wallets: [WALLET, WALLET_2], labels: { [WALLET]: "Treasury" } }) {
  const res = await server!.request("POST", "/api/portfolios", { body });
  expect(res.status).toBe(201);
  return res.body;
}

describe("Portfolios", () => {
  it("saves Wallets as a named Portfolio and returns a Portfolio Link with a warning", async () => {
    await start();
    const saved = await save();
    expect(saved.link).toBe(`/#p=${saved.token}`);
    expect(saved.warning).toMatch(/lose this link.*lose the Portfolio/i);
    expect(saved.portfolio).toEqual({
      name: "Funds",
      wallets: [{ wallet: WALLET, label: "Treasury" }, { wallet: WALLET_2 }],
    });
  });

  it("opens the saved Portfolio with its link", async () => {
    await start();
    const { token } = await save();
    const res = await server!.request("GET", "/api/portfolio", { token });
    expect(res.status).toBe(200);
    expect(res.body.portfolio).toEqual({ name: "Funds", wallets: [{ wallet: WALLET, label: "Treasury" }, { wallet: WALLET_2 }] });
  });

  it("refuses a missing or wrong link", async () => {
    await start();
    const { token } = await save();
    expect((await server!.request("GET", "/api/portfolio")).status).toBe(401);
    expect((await server!.request("GET", "/api/portfolio", { token: token + "x" })).status).toBe(404);
    expect((await server!.request("GET", "/api/portfolio", { token: "nonsense" })).status).toBe(404);
  });

  it("requires a name and at least one Wallet", async () => {
    await start();
    expect((await server!.request("POST", "/api/portfolios", { body: { name: " ", wallets: [WALLET] } })).status).toBe(400);
    expect((await server!.request("POST", "/api/portfolios", { body: { name: "X", wallets: [MINT] } })).status).toBe(400);
  });

  it("checks addresses on save, swapping a token account for its Wallet and keeping its label", async () => {
    await start();
    const saved = await save({ name: "Mixed", wallets: [WALLET, TOKEN_ACCOUNT, MINT, "0OIl"], labels: { [TOKEN_ACCOUNT]: "Trader" } });
    expect(saved.portfolio.wallets).toEqual([{ wallet: WALLET }, { wallet: WALLET_2, label: "Trader" }]);
    expect(saved.rejected.map((r: any) => r.address)).toEqual(["0OIl", MINT]);
  });

  it("renames, adds and removes Wallets, and changes labels", async () => {
    await start();
    const { token } = await save({ name: "Funds", wallets: [WALLET], labels: { [WALLET]: "Treasury" } });

    let res = await server!.request("PATCH", "/api/portfolio", { token, body: { name: "Renamed" } });
    expect(res.body.portfolio).toEqual({ name: "Renamed", wallets: [{ wallet: WALLET, label: "Treasury" }] });

    res = await server!.request("PATCH", "/api/portfolio", { token, body: { wallets: [WALLET_2, MINT], labels: { [WALLET_2]: "Desk" } } });
    expect(res.status).toBe(200);
    expect(res.body.rejected.map((r: any) => r.address)).toEqual([MINT]);
    expect(res.body.portfolio).toEqual({ name: "Renamed", wallets: [{ wallet: WALLET_2, label: "Desk" }] });

    res = await server!.request("PATCH", "/api/portfolio", { token, body: { labels: { [WALLET_2]: "" } } });
    expect(res.body.portfolio.wallets).toEqual([{ wallet: WALLET_2 }]);

    res = await server!.request("GET", "/api/portfolio", { token });
    expect(res.body.portfolio).toEqual({ name: "Renamed", wallets: [{ wallet: WALLET_2 }] });
  });

  it("treats labels sent with Wallets as the full set, so a label left out is removed", async () => {
    await start();
    const { token } = await save();
    const res = await server!.request("PATCH", "/api/portfolio", { token, body: { wallets: [WALLET, WALLET_2], labels: {} } });
    expect(res.body.portfolio.wallets).toEqual([{ wallet: WALLET }, { wallet: WALLET_2 }]);
  });

  it("keeps a token account's label when its Wallet was also entered first", async () => {
    await start();
    const saved = await save({ name: "Dup", wallets: [WALLET_2, TOKEN_ACCOUNT], labels: { [TOKEN_ACCOUNT]: "Trader" } });
    expect(saved.portfolio.wallets).toEqual([{ wallet: WALLET_2, label: "Trader" }]);
  });

  it("refuses an edit that would leave no Wallets or more than 20", async () => {
    await start();
    const { token } = await save();
    expect((await server!.request("PATCH", "/api/portfolio", { token, body: { wallets: [MINT] } })).status).toBe(400);
    const many = Array.from({ length: 21 }, (_, n) => encodeBase58(Uint8Array.from({ length: 32 }, (_, i) => (i === 31 ? n + 1 : 7))));
    expect((await server!.request("PATCH", "/api/portfolio", { token, body: { wallets: many } })).status).toBe(400);
    expect((await server!.request("GET", "/api/portfolio", { token })).body.portfolio.wallets).toHaveLength(2);
  });

  it("keeps the same Wallet in several Portfolios with different labels", async () => {
    await start();
    const a = await save({ name: "A", wallets: [WALLET], labels: { [WALLET]: "Mine" } });
    const b = await save({ name: "B", wallets: [WALLET], labels: { [WALLET]: "Theirs" } });
    await server!.request("PATCH", "/api/portfolio", { token: b.token, body: { labels: { [WALLET]: "Changed" } } });
    expect((await server!.request("GET", "/api/portfolio", { token: a.token })).body.portfolio.wallets).toEqual([{ wallet: WALLET, label: "Mine" }]);
    expect((await server!.request("GET", "/api/portfolio", { token: b.token })).body.portfolio.wallets).toEqual([{ wallet: WALLET, label: "Changed" }]);
  });

  it("makes a new link that stops the old one working", async () => {
    await start();
    const { token } = await save();
    const res = await server!.request("POST", "/api/portfolio/link", { token });
    expect(res.status).toBe(200);
    expect(res.body.token).not.toBe(token);
    expect(res.body.link).toBe(`/#p=${res.body.token}`);
    expect((await server!.request("GET", "/api/portfolio", { token })).status).toBe(404);
    expect((await server!.request("PATCH", "/api/portfolio", { token, body: { name: "Hijack" } })).status).toBe(404);
    expect((await server!.request("GET", "/api/portfolio", { token: res.body.token })).body.portfolio.name).toBe("Funds");
  });

  it("deletes the Portfolio so its link no longer works", async () => {
    await start();
    const { token } = await save();
    expect((await server!.request("DELETE", "/api/portfolio", { token })).status).toBe(204);
    expect((await server!.request("GET", "/api/portfolio", { token })).status).toBe(404);
    expect((await server!.request("DELETE", "/api/portfolio", { token })).status).toBe(404);
  });

  it("stores link secrets only as hashes", async () => {
    const store = openPortfolioStore(":memory:");
    await start(store);
    const { token } = await save();
    const secret = token.split(".")[1];
    const dump = JSON.stringify(store.dumpForTest());
    expect(dump).not.toContain(secret);
    expect(dump).toContain("Funds");
  });
});
