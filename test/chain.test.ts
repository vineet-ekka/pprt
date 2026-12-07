// The chain-reading adapter: decodes Solana JSON-RPC into plain facts. Checked against recorded mainnet responses where practical.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createRpcChain, SYSTEM_PROGRAM } from "../src/chain.js";
import { fakeRpc, fixtureRpc } from "./support/fakes.js";

const recorded = JSON.parse(readFileSync(new URL("./fixtures/chain/accounts.json", import.meta.url), "utf8"));
const chain = createRpcChain(fixtureRpc(recorded.calls));

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const MISSING = "9sKWTSsnxHuRHSWtzmdftT39nFdk5DZFdKiAEQ1nkJG2";

describe("Chain: what an address is (recorded mainnet)", () => {
  it("a Wallet", async () => expect(await chain.account(WALLET)).toEqual({ kind: "wallet" }));
  it("a token mint", async () => expect(await chain.account("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toEqual({ kind: "mint" }));
  it("a token account, with the Wallet that owns it", async () =>
    expect(await chain.account("25j4f2mKY5taQ3KnnUbk9KriZTbawDaoaiAYL1MPBkNS")).toEqual({ kind: "token-account", wallet: "SBKL5VBhPL68Fx7goXmEHfXiWGnmzXM67A4T4Ut7qcH" }));
  it("an account owned by a program", async () =>
    expect(await chain.account("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4")).toEqual({ kind: "program-owned", owner: "BPFLoaderUpgradeab1e11111111111111111111111" }));
  it("no account at all", async () => expect(await chain.account(MISSING)).toEqual({ kind: "missing" }));
  it("whether an address has any history", async () => {
    expect(await chain.hasHistory(WALLET)).toBe(true);
    expect(await chain.hasHistory(MISSING)).toBe(false);
  });
  it("the chain tip", async () => expect(await chain.tip()).toBe(478693381));
});

describe("Chain: what an address is (hand-built)", () => {
  it("a nonce account: System-owned, but holding data", async () => {
    const nonce = createRpcChain(fakeRpc({ getAccountInfo: { context: { slot: 1 }, value: { owner: SYSTEM_PROGRAM, lamports: 1, data: { parsed: { type: "initialized", info: {} } } } } }));
    expect(await nonce.account("any")).toEqual({ kind: "nonce" });
  });
});
