// The outside world sits behind these interfaces so tests can swap in fakes.

/** Raw Solana JSON-RPC: returns the `result` field, throws on transport or RPC error. */
export interface SolanaRpc {
  call<T = unknown>(method: string, params: unknown[]): Promise<T>;
}

/** USD prices by mint. Mints with no price are simply missing from the result. */
export interface PriceService {
  getUsdPrices(mints: string[]): Promise<Record<string, number>>;
}

export interface Clock {
  now(): number;
}
