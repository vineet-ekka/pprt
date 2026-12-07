import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { Clock, PriceService, SolanaRpc } from "./ports.js";
import type { Venue, VenueResult } from "./venue.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { isBase58Address } from "./address.js";

export interface AppDeps {
  rpc: SolanaRpc;
  prices: PriceService;
  clock: Clock;
  venues?: Venue[];
}

const PAGE = new URL("../public/index.html", import.meta.url);

export function createAppServer(deps: AppDeps) {
  const venues = deps.venues ?? [createHoldingsVenue({ rpc: deps.rpc })];

  async function viewWallet(wallet: string) {
    const results = await Promise.all(venues.map((v) => readVenue(v, wallet)));
    const mints = [...new Set(results.flatMap((r) => r.tradingAccounts.flatMap((a) => a.assets.map((x) => x.mint))))];
    const prices = await deps.prices.getUsdPrices(mints);
    // Unpriced assets never count; with nothing priced the total is unknown (null), not $0.
    let totalUsd: number | null = null;
    for (const r of results)
      for (const a of r.tradingAccounts)
        for (const asset of a.assets) {
          const p = prices[asset.mint];
          asset.usdValue = p === undefined ? "unpriced" : Number(asset.amount) * p;
          if (typeof asset.usdValue === "number") totalUsd = (totalUsd ?? 0) + asset.usdValue;
        }
    return { wallet, venues: results, totalUsd };
  }

  async function readVenue(venue: Venue, wallet: string): Promise<VenueResult> {
    const fetchedAt = deps.clock.now();
    try {
      const read = await venue.read(wallet, await venue.discover(wallet));
      return {
        venue: venue.name,
        status: venue.status(),
        slot: read.slot,
        fetchedAt,
        tradingAccounts: read.tradingAccounts.map((a) => ({
          ...a,
          assets: a.assets.map((x) => ({ ...x, usdValue: "unpriced" as const })),
        })),
      };
    } catch (err) {
      return { venue: venue.name, status: "red", slot: null, fetchedAt, tradingAccounts: [], error: String((err as Error).message ?? err) };
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(await readFile(PAGE));
    }
    if (req.method === "POST" && req.url === "/api/view") {
      let body: unknown;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return json(res, 400, { error: "Body must be JSON" });
      }
      const wallets = (body as { wallets?: unknown })?.wallets;
      if (!Array.isArray(wallets) || wallets.length === 0 || !wallets.every((w) => typeof w === "string"))
        return json(res, 400, { error: "Expected { wallets: string[] }" });
      const bad = wallets.filter((w) => !isBase58Address(w.trim()));
      if (bad.length) return json(res, 400, { error: "Not a valid Solana address", invalid: bad });
      return json(res, 200, { wallets: await Promise.all(wallets.map((w) => viewWallet(w.trim()))) });
    }
    json(res, 404, { error: "Not found" });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err) => json(res, 500, { error: String(err?.message ?? err) }));
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 64 * 1024): Promise<string> {
  let data = "";
  for await (const chunk of req) {
    data += chunk;
    if (data.length > limit) throw new Error("Body too large");
  }
  return data;
}
