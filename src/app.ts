import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { Clock, SolanaRpc, TokenInfoService } from "./ports.js";
import type { Venue, VenueResult } from "./venue.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { isBase58Address } from "./address.js";

export interface AppDeps {
  rpc: SolanaRpc;
  tokens: TokenInfoService;
  clock: Clock;
  venues?: Venue[];
}

const PAGE = new URL("../public/index.html", import.meta.url);

export function createAppServer(deps: AppDeps) {
  const venues = deps.venues ?? [createHoldingsVenue({ rpc: deps.rpc })];

  /** One refresh: read every Wallet at every Venue, then look up all token names and prices together so totals are consistent. */
  async function viewWallets(wallets: string[]) {
    const read = await Promise.all(
      wallets.map(async (wallet) => ({ wallet, venues: await Promise.all(venues.map((v) => readVenue(v, wallet))) })),
    );
    const assets = read.flatMap((w) => w.venues.flatMap((v) => v.tradingAccounts.flatMap((a) => a.assets)));
    const tokenInfo = await deps.tokens.getTokenInfo([...new Set(assets.map((asset) => asset.mint))]);
    for (const asset of assets) {
      const token = tokenInfo[asset.mint] ?? {};
      asset.usdValue = token.usdPrice === undefined ? "unpriced" : Number(asset.amount) * token.usdPrice;
      if (asset.symbol === null) {
        asset.symbol = token.symbol ?? null;
        asset.name = token.name ?? null;
      }
    }
    return read.map((w) => ({ ...w, totalUsd: totalOf(w.venues) }));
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
      return json(res, 200, { wallets: await viewWallets(wallets.map((w) => w.trim())) });
    }
    json(res, 404, { error: "Not found" });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err) => json(res, 500, { error: String(err?.message ?? err) }));
  });
}

/** Sum of priced assets. Unpriced assets never count; with nothing priced the total is unknown (null), not $0. */
function totalOf(venueResults: VenueResult[]): number | null {
  let total: number | null = null;
  for (const v of venueResults)
    for (const account of v.tradingAccounts)
      for (const asset of account.assets) if (typeof asset.usdValue === "number") total = (total ?? 0) + asset.usdValue;
  return total;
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
