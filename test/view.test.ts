// Reading a View: Wallets read across Venues, priced together and totalled, without going through HTTP.
import { describe, expect, it } from "vitest";
import { createViewReader } from "../src/view.js";
import { createHoldingsVenue, SOL_MINT } from "../src/venues/holdings.js";
import { fakeChain, fakeClock, fakeTokens, type FakeChain } from "./support/fakes.js";

const WALLET = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const WALLET_2 = "FWYdkG9FeeVWRjfKVi2n65BF74wy5CBo8v3tYqQjakf4";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";

const twoWallets = (opts: { tip?: number | Error } = {}) =>
  fakeChain({
    ...opts,
    wallets: {
      [WALLET]: { lamports: 1_000_000_000, tokens: [{ mint: USDC, amount: "2000000", decimals: 6 }] },
      [WALLET_2]: { lamports: 2_000_000_000, tokens: [{ mint: BONK, amount: "10000000", decimals: 5 }] },
    },
  });

function setup(chain: FakeChain = twoWallets()) {
  const tokens = fakeTokens({ [SOL_MINT]: 100, [USDC]: 1, [BONK]: 0.01 });
  const reader = createViewReader({ venues: [createHoldingsVenue({ chain })], tokens, chain, clock: fakeClock(0) });
  return { reader, tokens };
}

describe("View reading", () => {
  it("prices every Wallet in one token lookup when nobody waits on single Wallets", async () => {
    const { reader, tokens } = setup();
    const view = await reader.read([{ wallet: WALLET }, { wallet: WALLET_2 }], { [WALLET]: "Treasury" });
    expect(tokens.calls).toHaveLength(1);
    expect(view.wallets.map((w) => [w.wallet, w.label, w.totalUsd])).toEqual([
      [WALLET, "Treasury", 102],
      [WALLET_2, undefined, 201],
    ]);
    expect(view.combined.totalUsd).toBe(303);
  });

  it("prices each Wallet as it arrives when someone waits on single Wallets, looking each mint up once", async () => {
    const { reader, tokens } = setup();
    const seen: string[] = [];
    const view = await reader.read([{ wallet: WALLET }, { wallet: WALLET_2 }], {}, { onWallet: (w) => seen.push(w.wallet) });
    expect(seen.sort()).toEqual([WALLET, WALLET_2].sort());
    const looked = tokens.calls.flat();
    expect(looked.sort()).toEqual([...new Set(looked)].sort());
    expect(view.combined.totalUsd).toBe(303);
  });

  it("hands over a Wallet as soon as it is priced, without waiting for slower ones", async () => {
    const chain = twoWallets();
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const { reader } = setup({ ...chain, balance: async (w) => (w === WALLET && (await slow), chain.balance(w)) });
    const first = new Promise<string>((resolve) => {
      const reading = reader.read([{ wallet: WALLET }, { wallet: WALLET_2 }], {}, { onWallet: (w) => resolve(w.wallet) });
      void reading;
    });
    expect(await first).toBe(WALLET_2);
    release();
  });

  it("shows a Venue as yellow when the chain tip can't be read", async () => {
    const { reader } = setup(twoWallets({ tip: new Error("tip down") }));
    const view = await reader.read([{ wallet: WALLET }], {});
    expect(view.wallets[0]!.venues[0]!.status).toBe("yellow");
  });
});
