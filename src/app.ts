import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { Clock, SolanaRpc, TokenInfo, TokenInfoService } from "./ports.js";
import type { PricedAsset, Venue, VenueResult } from "./venue.js";
import { assetsOf, combine, sumUsd } from "./combine.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { venueStatus } from "./status.js";
import { MAX_WALLETS, checkAddresses, checkFormat, parseAddresses, type CheckedWallet } from "./address.js";

export interface AppDeps {
  rpc: SolanaRpc;
  tokens: TokenInfoService;
  clock: Clock;
  venues?: Venue[];
}

/** Labels by Wallet address. */
type Labels = Record<string, string>;
const MAX_LABEL = 60;

const PAGE = new URL("../public/index.html", import.meta.url);

export function createAppServer(deps: AppDeps) {
  const venues = deps.venues ?? [createHoldingsVenue({ rpc: deps.rpc })];

  /**
   * Token names and prices for one refresh. Each mint is looked up once per refresh, so every
   * Wallet in it shares the same prices and totals stay consistent, even when Wallets arrive one by one.
   */
  function createPricer() {
    const known = new Map<string, Promise<TokenInfo | undefined>>();
    return async (assets: PricedAsset[]) => {
      const missing = [...new Set(assets.map((a) => a.mint))].filter((m) => !known.has(m));
      if (missing.length) {
        // A failed lookup leaves those mints unpriced rather than failing the refresh.
        const lookup = deps.tokens.getTokenInfo(missing).catch(() => ({}) as Record<string, TokenInfo>);
        for (const m of missing) known.set(m, lookup.then((info) => info[m]));
      }
      for (const asset of assets) {
        const token = (await known.get(asset.mint)) ?? {};
        asset.usdValue = token.usdPrice === undefined ? "unpriced" : Number(asset.amount) * token.usdPrice;
        if (asset.symbol === null) {
          asset.symbol = token.symbol ?? null;
          asset.name = token.name ?? null;
        }
      }
    };
  }

  /** The chain tip, read once per refresh to measure each Venue's RPC lag; null if it can't be read. */
  const readTip = () => deps.rpc.call<number>("getSlot", [{ commitment: "confirmed" }]).catch(() => null);

  async function readWallet({ wallet, note, warning }: CheckedWallet, labels: Labels, tip: Promise<number | null>) {
    const label = labels[wallet];
    return { wallet, ...(label && { label }), note, warning, venues: await Promise.all(venues.map((v) => readVenue(v, wallet, tip))) };
  }

  function priced<W extends { venues: VenueResult[] }>(w: W) {
    for (const v of w.venues) v.totalUsd = sumUsd(assetsOf([v]));
    return { ...w, totalUsd: sumUsd(assetsOf(w.venues)) };
  }

  async function readVenue(venue: Venue, wallet: string, tip: Promise<number | null>): Promise<VenueResult> {
    const fetchedAt = deps.clock.now();
    try {
      const read = await venue.read(wallet, await venue.discover(wallet));
      return {
        venue: venue.name,
        status: venueStatus({ fetchedAt, now: deps.clock.now(), slot: read.slot, tipSlot: await tip }),
        slot: read.slot,
        fetchedAt,
        tradingAccounts: read.tradingAccounts.map((a) => ({
          ...a,
          assets: a.assets.map((x) => ({ ...x, usdValue: "unpriced" as const })),
        })),
        totalUsd: null,
      };
    } catch (err) {
      return { venue: venue.name, status: "red", slot: null, fetchedAt, tradingAccounts: [], totalUsd: null, error: String((err as Error).message ?? err) };
    }
  }

  /** Reads and checks the request; returns the checked Wallets, or an error to send as 400. */
  async function parseRequest(req: IncomingMessage) {
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return { error: "Body must be JSON" };
    }
    const { wallets, input, labels = {} } = (body ?? {}) as { wallets?: unknown; input?: unknown; labels?: unknown };
    const raw = typeof input === "string" ? [input] : wallets;
    if (!Array.isArray(raw) || !raw.every((w) => typeof w === "string"))
      return { error: "Expected { input: string } or { wallets: string[] }, with optional { labels: { [wallet]: string } }" };
    if (typeof labels !== "object" || labels === null || Array.isArray(labels) || !Object.values(labels).every((l) => typeof l === "string"))
      return { error: "labels must map each Wallet to a text label" };
    const cleanLabels: Labels = Object.fromEntries(
      Object.entries(labels as Record<string, string>).map(([w, l]) => [w, l.trim().slice(0, MAX_LABEL)]).filter(([, l]) => l),
    );
    const addresses = parseAddresses(raw);
    if (addresses.length === 0) return { error: "Enter at least one Wallet address" };
    const format = checkFormat(addresses);
    // Counted before token accounts are swapped for owners: a swap never adds a Wallet.
    if (format.valid.length > MAX_WALLETS)
      return { error: `You entered ${format.valid.length} Wallets; at most ${MAX_WALLETS} can be viewed at once.` };
    const checked = await checkAddresses(deps.rpc, format.valid);
    return { wallets: checked.wallets, rejected: [...format.rejected, ...checked.rejected], labels: cleanLabels };
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(await readFile(PAGE));
    }
    if (req.method === "POST" && req.url === "/api/view") {
      const parsed = await parseRequest(req);
      if ("error" in parsed) return json(res, 400, { error: parsed.error });
      // All Wallets are read first, so one token lookup covers the whole refresh.
      const tip = readTip();
      const read = await Promise.all(parsed.wallets.map((w) => readWallet(w, parsed.labels, tip)));
      await createPricer()(read.flatMap((w) => assetsOf(w.venues)));
      const wallets = read.map(priced);
      return json(res, 200, { wallets, rejected: parsed.rejected, combined: combine(wallets) });
    }
    if (req.method === "POST" && req.url === "/api/view/stream") {
      const parsed = await parseRequest(req);
      if ("error" in parsed) return json(res, 400, { error: parsed.error });
      // Newline-delimited JSON: a start line, one line per Wallet as it finishes, then the combined view.
      res.writeHead(200, { "content-type": "application/x-ndjson" });
      const send = (line: unknown) => res.write(JSON.stringify(line) + "\n");
      send({ type: "start", wallets: parsed.wallets.map((w) => w.wallet), rejected: parsed.rejected });
      const price = createPricer();
      const tip = readTip();
      const done = await Promise.all(
        parsed.wallets.map(async (w) => {
          const read = await readWallet(w, parsed.labels, tip);
          await price(assetsOf(read.venues));
          const wallet = priced(read);
          send({ type: "wallet", wallet });
          return wallet;
        }),
      );
      send({ type: "done", combined: combine(done) });
      return res.end();
    }
    json(res, 404, { error: "Not found" });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.end(JSON.stringify({ type: "error", error: String(err?.message ?? err) }) + "\n");
      json(res, 500, { error: String(err?.message ?? err) });
    });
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
