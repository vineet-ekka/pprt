// Seam 1: value history of saved Portfolios, driven through the HTTP API with the fake clock.
import { afterEach, describe, expect, it } from "vitest";
import { SOL_MINT } from "../src/venues/holdings.js";
import { startTestServer, fakeChain, fakeTokens, fakeClock, type TestServer } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const START = 1_700_000_000_000 - (1_700_000_000_000 % HOUR); // on the hour, so hourly buckets are easy to reason about

let server: TestServer | undefined;
afterEach(async () => server?.close());

async function setup() {
  const clock = fakeClock(START);
  const prices = { [SOL_MINT]: 100 };
  const tokens = fakeTokens(prices);
  server = await startTestServer({ chain: fakeChain({ wallets: { [WALLET]: { lamports: 2_000_000_000 } } }), tokens, clock });
  const { token } = (await server.request("POST", "/api/portfolios", { body: { name: "Funds", wallets: [WALLET] } })).body;
  const history = async () => (await server!.request("GET", "/api/portfolio/history", { token })).body.points as any[];
  /** Runs the background refresh every 5 minutes for `ms`, opening the Portfolio daily so it never pauses. */
  const runFor = async (ms: number) => {
    for (let t = 0; t < ms; t += 5 * MIN) {
      if (t % DAY === 0) await server!.request("GET", "/api/portfolio", { token });
      await server!.refreshDue();
      clock.advance(5 * MIN);
    }
  };
  return { clock, prices, history, runFor, server, token };
}

describe("value history", () => {
  it("lists each Snapshot's total, per Wallet and per Venue, oldest first", async () => {
    const { history, runFor, prices } = await setup();
    await runFor(5 * MIN);
    prices[SOL_MINT] = 150;
    await runFor(5 * MIN);
    const points = await history();
    expect(points.map((p) => [p.takenAt, p.totalUsd])).toEqual([[START, 200], [START + 5 * MIN, 300]]);
    expect(points[1].wallets).toEqual([{ wallet: WALLET, totalUsd: 300, venues: [{ venue: "holdings", totalUsd: 300 }] }]);
  });

  it("needs the Portfolio Link", async () => {
    const { server } = await setup();
    expect((await server.request("GET", "/api/portfolio/history")).status).toBe(401);
    expect((await server.request("GET", "/api/portfolio/history", { token: "nope.nope" })).status).toBe(404);
  });

  it("keeps 5-minute Snapshots for 7 days, then reduces them to one an hour", async () => {
    const { history, runFor, server } = await setup();
    await runFor(7 * DAY + 2 * HOUR);
    await server.refreshDue(); // runs at exactly 7 days 2 hours, so everything before START + 2 hours is reduced
    const points = await history();
    const old = points.filter((p) => p.takenAt < START + 2 * HOUR);
    const recent = points.filter((p) => p.takenAt >= START + 2 * HOUR);
    expect(old.map((p) => p.takenAt)).toEqual([START + 55 * MIN, START + HOUR + 55 * MIN]); // the last of each hour
    expect(recent).toHaveLength(7 * 24 * 12 + 1);
  });

  it("deletes Snapshots older than a year, but keeps the latest so the Portfolio still opens instantly", async () => {
    const { history, runFor, clock, server, token } = await setup();
    await runFor(HOUR);
    const last = START + 55 * MIN;
    clock.advance(366 * DAY); // nobody opens it, so refresh pauses after 30 days
    await server.refreshDue();
    expect((await history()).map((p) => p.takenAt)).toEqual([last]);
    expect((await server.request("GET", "/api/portfolio", { token })).body.snapshot.takenAt).toBe(last);
    await runFor(5 * MIN);
    expect((await history()).map((p) => p.takenAt)).toEqual([clock.now() - 5 * MIN]);
  });
});
