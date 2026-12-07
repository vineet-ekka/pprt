import type { PriceService } from "./ports.js";

/** Jupiter Price API. Missing or failed prices leave the mint out (shown as "unpriced"). */
export function createJupiterPrices(baseUrl = "https://lite-api.jup.ag/price/v3"): PriceService {
  return {
    async getUsdPrices(mints) {
      if (mints.length === 0) return {};
      try {
        const res = await fetch(`${baseUrl}?ids=${mints.join(",")}`, { signal: AbortSignal.timeout(5_000) });
        if (!res.ok) return {};
        const body = (await res.json()) as Record<string, { usdPrice?: number } | null>;
        const out: Record<string, number> = {};
        for (const m of mints) {
          const p = body[m]?.usdPrice;
          if (typeof p === "number") out[m] = p;
        }
        return out;
      } catch {
        return {};
      }
    },
  };
}
