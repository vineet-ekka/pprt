// The outside world sits behind these interfaces so tests can swap in fakes.

/** A fact read from the chain, with the slot it was read at. */
export interface AtSlot<T> {
  slot: number;
  value: T;
}

/** What kind of account sits at an address. */
export type AccountKind =
  | { kind: "missing" }
  | { kind: "wallet" }
  /** System-owned but holding data. */
  | { kind: "nonce" }
  | { kind: "token-account"; wallet: string }
  | { kind: "mint" }
  | { kind: "program-owned"; owner: string };

/** Reads Solana facts, already decoded. Each operation throws when the read fails. */
export interface Chain {
  /** A Wallet's SOL balance, in lamports. */
  balance(wallet: string): Promise<AtSlot<number>>;
  /** Every token account the Wallet owns, from both token programs. Raw amounts in base units. */
  tokenAccounts(wallet: string): Promise<AtSlot<{ mint: string; raw: bigint; decimals: number }[]>>;
  /** Native stake accounts whose withdraw authority is the Wallet, with their whole balance in lamports. */
  stakeAccounts(wallet: string): Promise<AtSlot<{ address: string; lamports: number }[]>>;
  account(address: string): Promise<AccountKind>;
  /** Whether the address has ever signed or received a transaction. */
  hasHistory(address: string): Promise<boolean>;
  /** The chain tip: the latest confirmed slot. */
  tip(): Promise<number>;
}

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
