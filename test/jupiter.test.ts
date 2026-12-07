// The Jupiter token lookup, with fetch faked: batching, response mapping and the optional API key.
import { describe, expect, it } from "vitest";
import { createJupiterTokens } from "../src/jupiter.js";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function fakeFetch(respond: (url: URL) => unknown) {
  const requests: { url: URL; headers: Headers }[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push({ url, headers: new Headers(init?.headers) });
    return new Response(JSON.stringify(respond(url)), { status: 200 });
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

describe("Jupiter token lookup", () => {
  it("maps symbol, name and USD price by mint, and skips mints Jupiter doesn't know", async () => {
    const { fetch, requests } = fakeFetch(() => [
      { id: USDC, symbol: "USDC", name: "USD Coin", usdPrice: 0.9998, decimals: 6 },
    ]);
    const tokens = createJupiterTokens({ fetch });
    expect(await tokens.getTokenInfo([USDC, "unknownMint"])).toEqual({
      [USDC]: { symbol: "USDC", name: "USD Coin", usdPrice: 0.9998 },
    });
    expect(requests[0]!.url.origin + requests[0]!.url.pathname).toBe("https://api.jup.ag/tokens/v2/search");
    expect(requests[0]!.url.searchParams.get("query")).toBe(`${USDC},unknownMint`);
    expect(requests[0]!.headers.has("x-api-key")).toBe(false);
  });

  it("asks in batches of at most 100 mints", async () => {
    const { fetch, requests } = fakeFetch(() => []);
    const mints = Array.from({ length: 250 }, (_, i) => `mint${i}`);
    await createJupiterTokens({ fetch }).getTokenInfo(mints);
    expect(requests.map((r) => r.url.searchParams.get("query")!.split(",").length)).toEqual([100, 100, 50]);
  });

  it("sends the API key when one is configured", async () => {
    const { fetch, requests } = fakeFetch(() => []);
    await createJupiterTokens({ fetch, apiKey: "k" }).getTokenInfo([USDC]);
    expect(requests[0]!.headers.get("x-api-key")).toBe("k");
  });

  it("returns nothing (all unpriced, unnamed) when Jupiter fails", async () => {
    const fetch = (async () => new Response("rate limited", { status: 429 })) as typeof globalThis.fetch;
    expect(await createJupiterTokens({ fetch }).getTokenInfo([USDC])).toEqual({});
  });
});
