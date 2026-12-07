// Seam 1: background refresh of saved Portfolios, driven through the HTTP API with the fake clock.
import { afterEach, describe, expect, it } from "vitest";
import { SOL_MINT } from "../src/venues/holdings.js";
import { startTestServer, walletRpc, fakeTokens, fakeClock, type TestServer } from "./support/fakes.js";
import type { SolanaRpc } from "../src/ports.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const START = 1_700_000_000_000;

let server: TestServer | undefined;
afterEach(async () => server?.close());

/** An RPC that counts balance reads (one per Wallet refresh) and can be made to fail. */
function countingRpc() {
  const inner = walletRpc({ lamports: 2_000_000_000 });
  const rpc: SolanaRpc & { reads: number; fail: boolean } = {
    reads: 0,
    fail: false,
    async call(method, params) {
      if (method === "getBalance") {
        rpc.reads++;
        if (rpc.fail) throw new Error("RPC down");
      }
      return inner.call(method, params);
    },
  };
  return rpc;
}

async function setup() {
  const rpc = countingRpc();
  const clock = fakeClock(START);
  const tokens = fakeTokens({ [SOL_MINT]: 100 });
  server = await startTestServer({ rpc, tokens, clock });
  const saved = await server.request("POST", "/api/portfolios", { body: { name: "Funds", wallets: [WALLET], labels: { [WALLET]: "Treasury" } } });
  rpc.reads = 0;
  const open = async () => (await server!.request("GET", "/api/portfolio", { token: saved.body.token })).body;
  return { rpc, clock, tokens, open, server };
}

describe("background refresh", () => {
  it("takes a first Snapshot of a new Portfolio on the next run", async () => {
    const { rpc, open, server } = await setup();
    expect((await open()).snapshot).toBeNull();
    await server.refreshDue();
    expect(rpc.reads).toBe(1);
    const { snapshot } = await open();
    expect(snapshot.takenAt).toBe(START);
    expect(snapshot.combined.totalUsd).toBe(200);
    expect(snapshot.wallets[0]).toMatchObject({ wallet: WALLET, label: "Treasury", totalUsd: 200 });
  });

  it("refreshes each Portfolio every 5 minutes, not more often", async () => {
    const { rpc, clock, server, open } = await setup();
    await server.refreshDue();
    clock.advance(4 * MIN);
    await server.refreshDue();
    expect(rpc.reads).toBe(1);
    clock.advance(MIN);
    await server.refreshDue();
    expect(rpc.reads).toBe(2);
    expect((await open()).snapshot.takenAt).toBe(START + 5 * MIN);
  });

  it("opens instantly from the latest Snapshot, without reading the chain, showing its age in the Venue Status", async () => {
    const { rpc, clock, server, open } = await setup();
    await server.refreshDue();
    rpc.reads = 0;
    const fresh = await open();
    expect(fresh.snapshot.wallets[0].venues[0]).toMatchObject({ status: "green", fetchedAt: START });
    clock.advance(2 * MIN);
    const old = await open();
    expect(rpc.reads).toBe(0);
    expect(old.snapshot.takenAt).toBe(START);
    expect(old.snapshot.wallets[0].venues[0]).toMatchObject({ status: "yellow", fetchedAt: START });
  });

  it("prices every asset in a Snapshot with one token lookup", async () => {
    const { tokens, server } = await setup();
    tokens.calls.length = 0;
    await server.refreshDue();
    expect(tokens.calls).toHaveLength(1);
  });

  it("keeps a failed Venue red in the Snapshot", async () => {
    const { rpc, server, open } = await setup();
    rpc.fail = true;
    await server.refreshDue();
    expect((await open()).snapshot.wallets[0].venues[0].status).toBe("red");
  });

  it("refreshes a Portfolio again soon after it is changed, and leaves unchanged ones alone", async () => {
    const { rpc, clock, server, open } = await setup();
    await server.refreshDue();
    const token = (await server.request("POST", "/api/portfolios", { body: { name: "x", wallets: [WALLET] } })).body.token;
    await server.refreshDue();
    rpc.reads = 0;
    clock.advance(MIN);
    await server.request("PATCH", "/api/portfolio", { token, body: { name: "Renamed" } });
    await server.refreshDue();
    expect(rpc.reads).toBe(1);
    expect((await open()).snapshot.takenAt).toBe(START);
  });

  it("pauses a Portfolio not opened for 30 days, and resumes when its link is next opened", async () => {
    const { rpc, clock, server, open } = await setup();
    await server.refreshDue();
    clock.advance(30 * DAY - 5 * MIN);
    await server.refreshDue();
    rpc.reads = 0;
    clock.advance(5 * MIN);
    await server.refreshDue();
    expect(rpc.reads).toBe(0);
    clock.advance(DAY);
    await server.refreshDue();
    expect(rpc.reads).toBe(0);

    const reopened = await open();
    expect(reopened.snapshot.takenAt).toBe(START + 30 * DAY - 5 * MIN);
    expect(reopened.snapshot.wallets[0].venues[0].status).toBe("yellow");
    await server.refreshDue();
    expect(rpc.reads).toBe(1);
    expect((await open()).snapshot.takenAt).toBe(START + 31 * DAY);
  });

  it("stops refreshing a deleted Portfolio", async () => {
    const { rpc, clock, server } = await setup();
    const { token } = (await server.request("POST", "/api/portfolios", { body: { name: "x", wallets: [WALLET] } })).body;
    await server.request("DELETE", "/api/portfolio", { token });
    await server.refreshDue();
    expect(rpc.reads).toBe(1);
    clock.advance(5 * MIN);
    await server.refreshDue();
    expect(rpc.reads).toBe(2);
  });
});
