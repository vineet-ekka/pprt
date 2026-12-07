// The Venue interface and the shared result format (spec 1.1, "Venue interface").

export type VenueStatus = "green" | "yellow" | "red";

export interface TradingAccount {
  address: string;
  kind: string;
  /** How the Venue itself names this Trading Account (for example "subaccount 2"), so it can be matched on the Venue's site. */
  id: string;
}

export interface Asset {
  /** Set by the Venue when it knows them (SOL); otherwise filled from the token lookup, or null. */
  symbol: string | null;
  name: string | null;
  mint: string;
  /** Decimal string, exact (no float rounding). */
  amount: string;
  decimals: number;
}

export interface PricedAsset extends Asset {
  usdValue: number | "unpriced";
}

export interface VenueRead {
  /** The slot the data was read at; compared with the chain tip for the Venue Status. A failed read throws (red). */
  slot: number;
  tradingAccounts: (TradingAccount & { assets: Asset[] })[];
}

export interface Venue {
  name: string;
  /** Find the Trading Accounts this Wallet has at the Venue. */
  discover(wallet: string): Promise<TradingAccount[]>;
  /** Read the contents of those Trading Accounts. */
  read(wallet: string, accounts: TradingAccount[]): Promise<VenueRead>;
}

/** The shared result format, per Wallet and Venue. */
export interface VenueResult {
  venue: string;
  status: VenueStatus;
  slot: number | null;
  fetchedAt: number;
  tradingAccounts: (TradingAccount & { assets: PricedAsset[] })[];
  /** Sum of priced assets at this Venue; null when nothing is priced. */
  totalUsd: number | null;
  error?: string;
}

/** Formats an integer amount in base units as an exact decimal string. */
export function formatUnits(raw: bigint, decimals: number): string {
  const neg = raw < 0n;
  const s = (neg ? -raw : raw).toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return (neg ? "-" : "") + whole + (frac ? "." + frac : "");
}
