// Seam 2: the Holdings Venue against recorded mainnet RPC responses.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHoldingsVenue, SOL_MINT } from "../src/venues/holdings.js";
import { createRpcChain } from "../src/chain.js";
import { fixtureRpc } from "./support/fakes.js";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/holdings/${name}.json`, import.meta.url), "utf8"));

async function readFixture(name: string) {
  const fixture = load(name);
  const venue = createHoldingsVenue({ chain: createRpcChain(fixtureRpc(fixture.calls)) });
  const result = await venue.read(fixture.wallet);
  const accounts = result.tradingAccounts.map(({ address, kind, id }) => ({ address, kind, id }));
  return { fixture, accounts, result };
}

describe("Holdings Venue (recorded mainnet)", () => {
  it("reads a Wallet with SOL only", async () => {
    const { fixture, accounts, result } = await readFixture("sol-only");
    expect(accounts).toEqual([{ address: fixture.wallet, kind: "wallet", id: "Wallet" }]);
    expect(result.slot).toBe(478648672);
    expect(result.tradingAccounts[0]!.assets).toEqual([
      { symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "0.990721984", decimals: 9 },
    ]);
  });

  it("reads classic and Token-2022 tokens, skipping empty token accounts", async () => {
    const { result } = await readFixture("tokens");
    const assets = result.tradingAccounts[0]!.assets;
    expect(assets[0]).toEqual({ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "5.886621463", decimals: 9 });
    // Classic token program.
    expect(assets).toContainEqual({ symbol: null, name: null, mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", amount: "1", decimals: 5 });
    expect(assets).toContainEqual({ symbol: null, name: null, mint: "2jUSPvEuxSxJ6nGpUHyXVAcNxyhugPC1iBeNjhTXzAUy", amount: "0.02298112", decimals: 8 });
    // Token-2022.
    expect(assets).toContainEqual({ symbol: null, name: null, mint: "9qq4VMFiMG8FGYjJVktzLvUWmRKNE3psq8kpo138pump", amount: "10000", decimals: 6 });
    // 10 classic + 4 non-empty Token-2022 accounts, plus SOL.
    expect(assets).toHaveLength(15);
    expect(assets.some((a) => a.amount === "0")).toBe(false);
  });

  it("reads native stake: one Trading Account per stake account the Wallet can withdraw", async () => {
    const { fixture, accounts, result } = await readFixture("stake");
    expect(accounts).toEqual([
      { address: fixture.wallet, kind: "wallet", id: "Wallet" },
      { address: "2ep6EGVQSQ6cGcd9a3SbUnHAsBMMY8LQU9Yyev5QC2eL", kind: "stake", id: "Stake account 2ep6…C2eL" },
    ]);
    expect(result.slot).toBe(478682367);
    expect(result.tradingAccounts[1]).toEqual({
      address: "2ep6EGVQSQ6cGcd9a3SbUnHAsBMMY8LQU9Yyev5QC2eL",
      kind: "stake",
      id: "Stake account 2ep6…C2eL",
      // The whole balance of the stake account, rent reserve included: it all comes back on withdrawal.
      assets: [{ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: "1", decimals: 9 }],
    });
  });

  it("looks up stake accounts once per read", async () => {
    const fixture = load("stake");
    const rpc = fixtureRpc(fixture.calls);
    const methods: string[] = [];
    const venue = createHoldingsVenue({ chain: createRpcChain({ call: (method, params) => (methods.push(method), rpc.call(method, params)) }) });
    await venue.read(fixture.wallet);
    expect(methods.filter((m) => m === "getProgramAccounts")).toHaveLength(1);
  });

  it("a Wallet with no stake has only the Wallet Trading Account", async () => {
    const { accounts } = await readFixture("tokens");
    expect(accounts.map((a) => a.kind)).toEqual(["wallet"]);
  });
});
