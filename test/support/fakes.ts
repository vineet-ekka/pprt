import type { AddressInfo } from "node:net";
import { createAppServer, type AppDeps } from "../../src/app.js";
import type { AccountKind, Chain, Clock, SolanaRpc, TokenInfo, TokenInfoService } from "../../src/ports.js";
import { openPortfolioStore } from "../../src/portfolios.js";

/** Fake raw RPC, for Chain adapter tests: each method returns a fixed result, or throws if given an Error. */
export function fakeRpc(results: Record<string, unknown>): SolanaRpc {
  return {
    async call(method) {
      if (!(method in results)) throw new Error(`fakeRpc: no result for ${method}`);
      const r = results[method];
      if (r instanceof Error) throw r;
      return r as never;
    },
  };
}

/** Replays recorded mainnet JSON-RPC responses (Chain adapter tests), matched by method and params. */
export function fixtureRpc(
  calls: { method: string; params: unknown[]; response: { result?: unknown; error?: unknown } }[],
): SolanaRpc {
  return {
    async call(method, params) {
      const hit = calls.find((c) => c.method === method && JSON.stringify(c.params) === JSON.stringify(params));
      if (!hit) throw new Error(`fixtureRpc: no recording for ${method} ${JSON.stringify(params)}`);
      if (hit.response.error) throw new Error(JSON.stringify(hit.response.error));
      return hit.response.result as never;
    },
  };
}

export interface FakeWallet {
  lamports: number;
  /** Raw amounts in base units, as strings. */
  tokens?: { mint: string; amount: string; decimals: number }[];
  /** Stake accounts the Wallet can withdraw from. */
  stakes?: { address: string; lamports: number }[];
  /** Whether the Wallet has any past transactions (default true). */
  history?: boolean;
}

export type FakeChain = Chain & {
  /** The Wallets read, one entry per Wallet refresh. */
  reads: string[];
  /** When set, every Wallet read fails with this error. */
  fail?: Error;
};

/**
 * Fake Chain. A Wallet with SOL is a Wallet; one with none is "missing", like an unfunded address on chain.
 * Other addresses are what `accounts` says; any other address can't be read.
 */
export function fakeChain({
  slot = 1,
  tip = slot,
  wallets = {},
  accounts = {},
}: {
  /** The slot every read reports. */
  slot?: number;
  /** The chain tip (defaults to `slot`: no lag), or an Error to make reading it fail. */
  tip?: number | Error;
  wallets?: Record<string, FakeWallet>;
  accounts?: Record<string, AccountKind>;
}): FakeChain {
  const walletAt = (address: string) => {
    const wallet = wallets[address];
    if (!wallet) throw new Error(`fakeChain: no Wallet ${address}`);
    return wallet;
  };
  const chain: FakeChain = {
    reads: [],
    async balance(address) {
      chain.reads.push(address);
      if (chain.fail) throw chain.fail;
      return { slot, value: walletAt(address).lamports };
    },
    async tokenAccounts(address) {
      if (chain.fail) throw chain.fail;
      return { slot, value: (walletAt(address).tokens ?? []).map((t) => ({ mint: t.mint, raw: BigInt(t.amount), decimals: t.decimals })) };
    },
    async stakeAccounts(address) {
      if (chain.fail) throw chain.fail;
      return { slot, value: walletAt(address).stakes ?? [] };
    },
    async account(address) {
      if (accounts[address]) return accounts[address]!;
      return walletAt(address).lamports ? { kind: "wallet" } : { kind: "missing" };
    },
    async hasHistory(address) {
      return wallets[address]?.history ?? true;
    },
    async tip() {
      if (tip instanceof Error) throw tip;
      return tip;
    },
  };
  return chain;
}

/** Fake Jupiter token lookup: prices and names by mint; `calls` records the mints asked for in each request. */
export function fakeTokens(
  prices: Record<string, number>,
  names: Record<string, { symbol: string; name: string }> = {},
): TokenInfoService & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async getTokenInfo(mints) {
      calls.push(mints);
      const out: Record<string, TokenInfo> = {};
      for (const m of mints) if (m in prices || m in names) out[m] = { ...names[m], usdPrice: prices[m] };
      return out;
    },
  };
}

/** A clock that only moves when told to. */
export function fakeClock(ms: number): Clock & { advance(by: number): void } {
  return { now: () => ms, advance: (by) => void (ms += by) };
}

export interface TestServer {
  url: string;
  post(path: string, body: unknown): Promise<{ status: number; body: any }>;
  /** Any method, with an optional Portfolio Link token sent as the bearer credential. */
  request(method: string, path: string, opts?: { body?: unknown; token?: string }): Promise<{ status: number; body: any }>;
  /** Runs the background refresh once, as the server's timer would. */
  refreshDue(): Promise<void>;
  close(): Promise<void>;
}

/** Starts the app; Portfolios go to a fresh in-memory database unless a store is given. */
export async function startTestServer(deps: Omit<AppDeps, "portfolios"> & Partial<Pick<AppDeps, "portfolios">>): Promise<TestServer> {
  const server = createAppServer({ portfolios: openPortfolioStore(":memory:"), ...deps });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    async post(path, body) {
      const res = await fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    },
    async request(method, path, { body, token } = {}) {
      const headers: Record<string, string> = {};
      if (body !== undefined) headers["content-type"] = "application/json";
      if (token !== undefined) headers.authorization = `Bearer ${token}`;
      const res = await fetch(url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    refreshDue: () => server.refreshDue(),
    close: () => new Promise((r) => server.close(() => r())),
  };
}
