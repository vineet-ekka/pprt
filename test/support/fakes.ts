import type { AddressInfo } from "node:net";
import { createAppServer, type AppDeps } from "../../src/app.js";
import type { Clock, SolanaRpc, TokenInfo, TokenInfoService } from "../../src/ports.js";
import { STAKE_PROGRAM, TOKEN_PROGRAM, TOKEN_2022_PROGRAM } from "../../src/venues/holdings.js";
import { SYSTEM_PROGRAM } from "../../src/address.js";
import { openPortfolioStore } from "../../src/portfolios.js";

/** Fake RPC: each method returns a fixed result, or throws if given an Error. */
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

/** Replays recorded mainnet JSON-RPC responses, matched by method and params. */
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

/** Fake RPC for one Wallet: SOL balance, token accounts and stake accounts, in the RPC's jsonParsed shape. */
export function walletRpc({
  slot = 1,
  lamports,
  tokens = [],
  stakes = [],
  history = true,
  tipSlot = slot,
}: {
  slot?: number;
  /** The chain tip getSlot reports (defaults to `slot`: no lag), or an Error to make getSlot fail. */
  tipSlot?: number | Error;
  lamports: number;
  tokens?: { mint: string; amount: string; decimals: number; program?: "token" | "token-2022" }[];
  /** Stake accounts the Wallet can withdraw from. */
  stakes?: { address: string; lamports: number }[];
  /** Whether the Wallet has any past transactions. */
  history?: boolean;
}): SolanaRpc {
  const programIds = { token: TOKEN_PROGRAM, "token-2022": TOKEN_2022_PROGRAM };
  return {
    async call(method, params) {
      if (method === "getAccountInfo")
        return { context: { slot }, value: lamports ? { owner: SYSTEM_PROGRAM, lamports, data: ["", "base64"] } : null } as never;
      if (method === "getSlot") {
        if (tipSlot instanceof Error) throw tipSlot;
        return tipSlot as never;
      }
      if (method === "getSignaturesForAddress") return (history ? [{ signature: "fake-signature" }] : []) as never;
      if (method === "getBalance") return { context: { slot }, value: lamports } as never;
      if (method === "getTokenAccountsByOwner") {
        const programId = (params[1] as { programId: string }).programId;
        const value = tokens
          .filter((t) => programIds[t.program ?? "token"] === programId)
          .map((t, i) => ({
            pubkey: `fake-token-account-${i}`,
            account: {
              owner: programId,
              data: { parsed: { info: { mint: t.mint, tokenAmount: { amount: t.amount, decimals: t.decimals } } } },
            },
          }));
        return { context: { slot }, value } as never;
      }
      if (method === "getProgramAccounts" && params[0] === STAKE_PROGRAM)
        return { context: { slot }, value: stakes.map((s) => ({ pubkey: s.address, account: { lamports: s.lamports } })) } as never;
      throw new Error(`walletRpc: unexpected ${method}`);
    },
  };
}

/** Fake RPC for an address that is not a Wallet: getAccountInfo returns this account (jsonParsed shape). */
export function accountRpc(account: { owner: string; parsed?: unknown }): SolanaRpc {
  return fakeRpc({ getAccountInfo: { context: { slot: 1 }, value: { owner: account.owner, lamports: 2_039_280, data: account.parsed ? { parsed: account.parsed } : ["", "base64"] } } });
}

/** Routes each call to the fake RPC for its Wallet: the first parameter, or the withdraw-authority filter of a stake lookup. getSlot goes to the first one. */
export function byWalletRpc(rpcs: Record<string, SolanaRpc>): SolanaRpc {
  const walletOf = (method: string, params: unknown[]) =>
    method === "getProgramAccounts"
      ? (params[1] as { filters: { memcmp: { bytes: string } }[] }).filters[0]!.memcmp.bytes
      : (params[0] as string);
  return {
    call: (method, params) =>
      (method === "getSlot" ? Object.values(rpcs)[0]! : rpcs[walletOf(method, params)]!).call(method, params),
  };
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
