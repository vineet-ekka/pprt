import type { TokenInfo, TokenInfoService } from "./ports.js";

const BATCH = 100; // Jupiter accepts up to 100 comma-separated mints per search.

/**
 * Jupiter Tokens API: symbol, name and USD price for each mint in one lookup.
 * Works without a key at a low rate limit; `apiKey` (x-api-key) raises it.
 * Failed or missing lookups leave mints out, so they show as unnamed and "unpriced".
 */
export function createJupiterTokens({
  fetch = globalThis.fetch,
  apiKey,
  baseUrl = "https://api.jup.ag/tokens/v2",
}: { fetch?: typeof globalThis.fetch; apiKey?: string; baseUrl?: string } = {}): TokenInfoService {
  async function lookup(mints: string[]): Promise<Record<string, TokenInfo>> {
    try {
      const res = await fetch(`${baseUrl}/search?query=${mints.join(",")}`, {
        headers: apiKey ? { "x-api-key": apiKey } : {},
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) return {};
      const body = (await res.json()) as { id: string; symbol?: string; name?: string; usdPrice?: number }[];
      const wanted = new Set(mints);
      const out: Record<string, TokenInfo> = {};
      for (const t of Array.isArray(body) ? body : []) {
        if (!wanted.has(t.id)) continue;
        out[t.id] = {
          ...(typeof t.symbol === "string" && { symbol: t.symbol }),
          ...(typeof t.name === "string" && { name: t.name }),
          ...(typeof t.usdPrice === "number" && { usdPrice: t.usdPrice }),
        };
      }
      return out;
    } catch {
      return {};
    }
  }

  return {
    async getTokenInfo(mints) {
      const out: Record<string, TokenInfo> = {};
      // Batches run one after another to stay within the keyless rate limit.
      for (let i = 0; i < mints.length; i += BATCH) Object.assign(out, await lookup(mints.slice(i, i + BATCH)));
      return out;
    },
  };
}
