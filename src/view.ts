// Reading a View: a set of Wallets read across every Venue, priced together and totalled.
import type { Chain, Clock, TokenInfo, TokenInfoService } from "./ports.js";
import type { PricedAsset, Venue, VenueResult } from "./venue.js";
import { assetsOf, combine, sumUsd, type CombinedView } from "./combine.js";
import { venueStatus } from "./status.js";
import type { CheckedWallet } from "./address.js";

/** Labels by Wallet address. */
export type Labels = Record<string, string>;

export interface WalletView extends Omit<CheckedWallet, "entered"> {
  label?: string;
  venues: VenueResult[];
  totalUsd: number | null;
}

export interface View {
  wallets: WalletView[];
  combined: CombinedView;
}

export interface ViewReader {
  /**
   * Reads the Wallets, in the order given. With `onWallet`, each Wallet is priced and handed over as soon as
   * it is read; without it, every Wallet is priced in one token lookup. Either way a mint has one price per View.
   */
  read(wallets: CheckedWallet[], labels: Labels, opts?: { onWallet?: (wallet: WalletView) => void }): Promise<View>;
}

export function createViewReader(deps: { venues: Venue[]; tokens: TokenInfoService; chain: Chain; clock: Clock }): ViewReader {
  /**
   * Token names and prices for one View. Each mint is looked up once, so every Wallet in it shares the
   * same prices and totals stay consistent, even when Wallets are priced one by one.
   */
  function createPricer() {
    const known = new Map<string, Promise<TokenInfo | undefined>>();
    return async (assets: PricedAsset[]) => {
      const missing = [...new Set(assets.map((a) => a.mint))].filter((m) => !known.has(m));
      if (missing.length) {
        // A failed lookup leaves those mints unpriced rather than failing the View.
        const lookup = deps.tokens.getTokenInfo(missing).catch(() => ({}) as Record<string, TokenInfo>);
        for (const m of missing) known.set(m, lookup.then((info) => info[m]));
      }
      for (const asset of assets) {
        const token = (await known.get(asset.mint)) ?? {};
        asset.usdValue = token.usdPrice === undefined ? "unpriced" : Number(asset.amount) * token.usdPrice;
        if (asset.symbol === null) {
          asset.symbol = token.symbol ?? null;
          asset.name = token.name ?? null;
        }
      }
    };
  }

  async function readVenue(venue: Venue, wallet: string, tip: Promise<number | null>): Promise<VenueResult> {
    const fetchedAt = deps.clock.now();
    try {
      const read = await venue.read(wallet);
      return {
        venue: venue.name,
        status: venueStatus({ fetchedAt, now: deps.clock.now(), slot: read.slot, tipSlot: await tip }),
        slot: read.slot,
        fetchedAt,
        tradingAccounts: read.tradingAccounts.map((a) => ({ ...a, assets: a.assets.map((x) => ({ ...x, usdValue: "unpriced" as const })) })),
        totalUsd: null,
      };
    } catch (err) {
      return { venue: venue.name, status: "red", slot: null, fetchedAt, tradingAccounts: [], totalUsd: null, error: String((err as Error).message ?? err) };
    }
  }

  async function readWallet({ wallet, note, warning }: CheckedWallet, labels: Labels, tip: Promise<number | null>) {
    const label = labels[wallet];
    return { wallet, ...(label && { label }), note, warning, venues: await Promise.all(deps.venues.map((v) => readVenue(v, wallet, tip))) };
  }

  function withTotals(w: Omit<WalletView, "totalUsd">): WalletView {
    for (const v of w.venues) v.totalUsd = sumUsd(assetsOf([v]));
    return { ...w, totalUsd: sumUsd(assetsOf(w.venues)) };
  }

  return {
    async read(checked, labels, { onWallet } = {}) {
      const price = createPricer();
      // The chain tip, read once per View to measure each Venue's RPC lag; null if it can't be read.
      const tip = deps.chain.tip().catch(() => null);
      let wallets: WalletView[];
      if (onWallet) {
        wallets = await Promise.all(
          checked.map(async (w) => {
            const read = await readWallet(w, labels, tip);
            await price(assetsOf(read.venues));
            const wallet = withTotals(read);
            onWallet(wallet);
            return wallet;
          }),
        );
      } else {
        const read = await Promise.all(checked.map((w) => readWallet(w, labels, tip)));
        await price(read.flatMap((w) => assetsOf(w.venues)));
        wallets = read.map(withTotals);
      }
      return { wallets, combined: combine(wallets) };
    },
  };
}
