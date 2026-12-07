// Seam 2: the Holdings Venue against a recorded mainnet RPC response.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHoldingsVenue } from "../src/venues/holdings.js";
import { fixtureRpc } from "./support/fakes.js";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/holdings/sol-only.json", import.meta.url), "utf8"),
);

describe("Holdings Venue (recorded mainnet)", () => {
  it("reads the SOL balance of a Wallet with SOL only", async () => {
    const venue = createHoldingsVenue({ rpc: fixtureRpc(fixture.calls) });

    const accounts = await venue.discover(fixture.wallet);
    expect(accounts).toEqual([{ address: fixture.wallet, kind: "wallet" }]);

    const read = await venue.read(fixture.wallet, accounts);
    expect(read.slot).toBe(478645029);
    expect(read.tradingAccounts[0]!.assets).toEqual([
      { symbol: "SOL", mint: "So11111111111111111111111111111111111111112", amount: "0.039869364", decimals: 9 },
    ]);
  });
});
