import type { SolanaRpc } from "./ports.js";

/** JSON-RPC over HTTP. In the cloud sandbox, run Node with NODE_USE_ENV_PROXY=1. */
export function createHttpRpc(url: string, timeoutMs = 10_000): SolanaRpc {
  let id = 0;
  return {
    async call(method, params) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`RPC ${method}: HTTP ${res.status}`);
      const body = (await res.json()) as { result?: unknown; error?: { message: string } };
      if (body.error) throw new Error(`RPC ${method}: ${body.error.message}`);
      return body.result as never;
    },
  };
}
