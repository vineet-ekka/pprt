// Optional live check against real mainnet. Runs only with LIVE=1, e.g.:
//   LIVE=1 NODE_USE_ENV_PROXY=1 npx vitest run test/live.test.ts
import { describe, expect, it } from "vitest";
import { createHttpRpc } from "../src/rpc.js";
import { createRpcChain } from "../src/chain.js";
import { createHoldingsVenue } from "../src/venues/holdings.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

describe.skipIf(!process.env.LIVE)("live mainnet", () => {
  it("reads SOL for a known Wallet", async () => {
    const venue = createHoldingsVenue({ chain: createRpcChain(createHttpRpc(process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com")) });
    const read = await venue.read(WALLET);
    expect(read.slot).toBeGreaterThan(0);
    expect(read.tradingAccounts[0]!.assets[0]!.symbol).toBe("SOL");
  }, 20_000);
});
