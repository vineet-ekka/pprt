// The outside world sits behind these interfaces so tests can swap in fakes.

/** Raw Solana JSON-RPC: returns the `result` field, throws on transport or RPC error. */
export interface SolanaRpc {
  call<T = unknown>(method: string, params: unknown[]): Promise<T>;
}

/** What is known about a token: any field may be missing. */
export interface TokenInfo {
  symbol?: string;
  name?: string;
  usdPrice?: number;
}

/** Token names and USD prices by mint, taken together. Unknown mints are missing from the result. */
export interface TokenInfoService {
  getTokenInfo(mints: string[]): Promise<Record<string, TokenInfo>>;
}

export interface Clock {
  now(): number;
}
