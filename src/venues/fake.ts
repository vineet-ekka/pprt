// A fake Venue with Trading Accounts (spec 1.1, "Venue interface"): proves several Venues and Trading Account identifiers work.
// Used by the tests, and in the running app when FAKE_VENUE=1, until spec 1.2 brings a real perpetuals Venue.
import type { Asset, TradingAccount, Venue } from "../venue.js";

export type FakeAccounts = (wallet: string) => (TradingAccount & { assets: Asset[] })[];

export function createFakeVenue({
  name = "fake-perps",
  accounts,
  slot = 1,
  fail,
  onRead,
}: {
  name?: string;
  /** Trading Accounts per Wallet; a Wallet not listed has none. */
  accounts: Record<string, (TradingAccount & { assets: Asset[] })[]> | FakeAccounts;
  slot?: number;
  /** When set, every read fails with this error (red Venue Status). */
  fail?: Error;
  /** Called during each read, e.g. to move a fake clock as if the read were slow. */
  onRead?: () => void;
}): Venue {
  const find: FakeAccounts = typeof accounts === "function" ? accounts : (wallet) => accounts[wallet] ?? [];
  return {
    name,
    async discover(wallet) {
      return find(wallet).map(({ address, kind, id }) => ({ address, kind, id }));
    },
    async read(wallet, tradingAccounts) {
      onRead?.();
      if (fail) throw fail;
      const byAddress = new Map(find(wallet).map((a) => [a.address, a]));
      return {
        slot,
        tradingAccounts: tradingAccounts.map((a) => ({ ...a, assets: (byAddress.get(a.address)?.assets ?? []).map((x) => ({ ...x })) })),
      };
    },
  };
}

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

/** Demo data for the running app: every Wallet gets subaccounts 0 and 2 holding made-up USDC. */
export const demoAccounts: FakeAccounts = (wallet) =>
  [0, 2].map((n) => ({
    address: `${wallet.slice(0, 8)}…sub${n}`,
    kind: "trading",
    id: `subaccount ${n}`,
    assets: [{ symbol: "USDC", name: "USD Coin", mint: USDC, amount: String(100 * (n + 1)), decimals: 6 }],
  }));
