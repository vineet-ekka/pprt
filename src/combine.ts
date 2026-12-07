// The combined view (spec 1.1, stories 20–21), built only from the shared result format.
import { formatUnits, type PricedAsset, type VenueResult } from "./venue.js";

export interface CombinedAsset {
  mint: string;
  symbol: string | null;
  name: string | null;
  /** Exact decimal string, summed across every Wallet and Venue. */
  amount: string;
  usdValue: number | "unpriced";
}

export interface CombinedView {
  totalUsd: number | null;
  venues: { venue: string; totalUsd: number | null }[];
  /** Priced assets by value, largest first, then unpriced ones. */
  assets: CombinedAsset[];
}

/** Sum of priced assets. Unpriced assets never count; with nothing priced the total is unknown (null), not $0. */
export function sumUsd(assets: PricedAsset[]): number | null {
  let total: number | null = null;
  for (const asset of assets) if (typeof asset.usdValue === "number") total = (total ?? 0) + asset.usdValue;
  return total;
}

export const assetsOf = (venues: VenueResult[]) => venues.flatMap((v) => v.tradingAccounts.flatMap((a) => a.assets));

export function combine(wallets: { venues: VenueResult[] }[]): CombinedView {
  const byVenue = new Map<string, PricedAsset[]>();
  for (const w of wallets)
    for (const v of w.venues) byVenue.set(v.venue, [...(byVenue.get(v.venue) ?? []), ...assetsOf([v])]);

  const byMint = new Map<string, CombinedAsset & { raw: bigint; decimals: number }>();
  for (const asset of [...byVenue.values()].flat()) {
    const seen = byMint.get(asset.mint);
    if (!seen) {
      const raw = toUnits(asset.amount, asset.decimals);
      byMint.set(asset.mint, { mint: asset.mint, symbol: asset.symbol, name: asset.name, amount: "", usdValue: asset.usdValue, raw, decimals: asset.decimals });
      continue;
    }
    // Venues may report one mint at different precisions; keep the finer one.
    if (asset.decimals > seen.decimals) {
      seen.raw *= 10n ** BigInt(asset.decimals - seen.decimals);
      seen.decimals = asset.decimals;
    }
    seen.raw += toUnits(asset.amount, seen.decimals);
    seen.symbol ??= asset.symbol;
    seen.name ??= asset.name;
    // One refresh shares one price per mint, so a mint is priced everywhere or nowhere.
    if (typeof asset.usdValue === "number") seen.usdValue = (typeof seen.usdValue === "number" ? seen.usdValue : 0) + asset.usdValue;
  }

  const assets = [...byMint.values()].map(({ raw, decimals, ...a }) => ({ ...a, amount: formatUnits(raw, decimals) }));
  const value = (a: CombinedAsset) => (typeof a.usdValue === "number" ? a.usdValue : -Infinity);
  return {
    totalUsd: sumUsd([...byVenue.values()].flat()),
    venues: [...byVenue].map(([venue, list]) => ({ venue, totalUsd: sumUsd(list) })),
    assets: assets.sort((a, b) => value(b) - value(a)),
  };
}

function toUnits(amount: string, decimals: number): bigint {
  const neg = amount.startsWith("-");
  const [whole = "0", frac = ""] = amount.replace("-", "").split(".");
  const units = BigInt(whole + frac.padEnd(decimals, "0").slice(0, decimals));
  return neg ? -units : units;
}

