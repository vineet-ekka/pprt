import type { AddressInfo } from "node:net";
import { createAppServer, type AppDeps } from "../../src/app.js";
import type { Clock, PriceService, SolanaRpc } from "../../src/ports.js";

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

export function fakePrices(prices: Record<string, number>): PriceService {
  return { async getUsdPrices(mints) { return Object.fromEntries(mints.filter((m) => m in prices).map((m) => [m, prices[m]!])); } };
}

export function fakeClock(ms: number): Clock {
  return { now: () => ms };
}

export interface TestServer {
  url: string;
  post(path: string, body: unknown): Promise<{ status: number; body: any }>;
  close(): Promise<void>;
}

export async function startTestServer(deps: AppDeps): Promise<TestServer> {
  const server = createAppServer(deps);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    async post(path, body) {
      const res = await fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
