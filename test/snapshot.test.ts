// Snapshots: built from a View, and shown later with each Venue Status aged to match.
import { describe, expect, it } from "vitest";
import { asOf, snapshotOf } from "../src/snapshot.js";
import { createViewReader } from "../src/view.js";
import { createHoldingsVenue, SOL_MINT } from "../src/venues/holdings.js";
import { FRESH_MS } from "../src/status.js";
import { fakeChain, fakeClock, fakeTokens } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const TAKEN_AT = 1_000_000;

async function aView() {
  const chain = fakeChain({ wallets: { [WALLET]: { lamports: 2_000_000_000 } } });
  const reader = createViewReader({ venues: [createHoldingsVenue({ chain })], tokens: fakeTokens({ [SOL_MINT]: 100 }), chain, clock: fakeClock(TAKEN_AT) });
  return reader.read([{ wallet: WALLET }], { [WALLET]: "Treasury" });
}

describe("Snapshot", () => {
  it("keeps the View's totals per Wallet and Venue, and the View itself as detail", async () => {
    const view = await aView();
    const snapshot = snapshotOf(view, TAKEN_AT);
    expect(snapshot.takenAt).toBe(TAKEN_AT);
    expect(snapshot.totals).toEqual({ totalUsd: 200, wallets: [{ wallet: WALLET, totalUsd: 200, venues: [{ venue: "holdings", totalUsd: 200 }] }] });
    expect(snapshot.detail).toBe(view);
  });

  it("shows the stored View with green turned yellow once it is no longer fresh, leaving the Snapshot as it was", async () => {
    const snapshot = snapshotOf(await aView(), TAKEN_AT);
    expect(asOf(snapshot, TAKEN_AT + 1)!.wallets[0]!.venues[0]!.status).toBe("green");
    const later = asOf(snapshot, TAKEN_AT + FRESH_MS)!;
    expect(later.takenAt).toBe(TAKEN_AT);
    expect(later.wallets[0]!.venues[0]!.status).toBe("yellow");
    expect(snapshot.detail!.wallets[0]!.venues[0]!.status).toBe("green");
  });

  it("shows nothing when there is no Snapshot, or it kept totals only", async () => {
    expect(asOf(undefined, TAKEN_AT)).toBeNull();
    expect(asOf({ ...snapshotOf(await aView(), TAKEN_AT), detail: null }, TAKEN_AT)).toBeNull();
  });
});
