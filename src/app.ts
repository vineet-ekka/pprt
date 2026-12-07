import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { Clock, SolanaRpc, TokenInfo, TokenInfoService } from "./ports.js";
import type { PricedAsset, Venue, VenueResult } from "./venue.js";
import { assetsOf, combine, sumUsd } from "./combine.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { venueStatus } from "./status.js";
import type { PortfolioStore, PortfolioWallet } from "./portfolios.js";
import { MAX_WALLETS, checkAddresses, checkFormat, parseAddresses, type CheckedWallet } from "./address.js";

export interface AppDeps {
  rpc: SolanaRpc;
  tokens: TokenInfoService;
  clock: Clock;
  venues?: Venue[];
  portfolios: PortfolioStore;
}

/** Labels by Wallet address. */
type Labels = Record<string, string>;
const MAX_LABEL = 60;
const MAX_NAME = 80;
const LINK_WARNING = "Keep this link safe: it is the only way into this Portfolio. If you lose this link, you lose the Portfolio.";
const linkFor = (token: string) => `/#p=${token}`;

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

  /** Reads the request body as JSON; returns an error to send as 400 if it isn't. */
  async function readJson(req: IncomingMessage): Promise<{ body: Record<string, unknown> } | { error: string }> {
    try {
      const body = JSON.parse(await readBody(req));
      if (typeof body !== "object" || body === null || Array.isArray(body)) return { error: "Body must be a JSON object" };
      return { body };
    } catch {
      return { error: "Body must be JSON" };
    }
  }

  /** Checks a labels map, trimming each label and dropping empty ones. */
  function checkLabels(labels: unknown = {}): { labels: Labels } | { error: string } {
    if (typeof labels !== "object" || labels === null || Array.isArray(labels) || !Object.values(labels).every((l) => typeof l === "string"))
      return { error: "labels must map each Wallet to a text label" };
    return {
      labels: Object.fromEntries(
        Object.entries(labels as Record<string, string>).map(([w, l]) => [w, l.trim().slice(0, MAX_LABEL)]).filter(([, l]) => l),
      ),
    };
  }

  /**
   * Runs the address checks on entered addresses. Labels are moved to the final Wallet address, so a label
   * typed against a token account follows the Wallet that replaced it.
   */
  async function checkWallets(raw: unknown, labels: Labels) {
    if (!Array.isArray(raw) || !raw.every((w) => typeof w === "string"))
      return { error: "Expected { input: string } or { wallets: string[] }, with optional { labels: { [wallet]: string } }" };
    const addresses = parseAddresses(raw);
    if (addresses.length === 0) return { error: "Enter at least one Wallet address" };
    const format = checkFormat(addresses);
    // Counted before token accounts are swapped for owners: a swap never adds a Wallet.
    if (format.valid.length > MAX_WALLETS)
      return { error: `You entered ${format.valid.length} Wallets; at most ${MAX_WALLETS} can be viewed at once.` };
    const checked = await checkAddresses(deps.rpc, format.valid);
    const finalLabels: Labels = {};
    for (const w of checked.wallets) {
      const label = labels[w.wallet] ?? (w.entered === undefined ? undefined : labels[w.entered]);
      if (label) finalLabels[w.wallet] = label;
    }
    return { wallets: checked.wallets, rejected: [...format.rejected, ...checked.rejected], labels: finalLabels };
  }

  /** Reads and checks a view request; returns the checked Wallets, or an error to send as 400. */
  async function parseRequest(req: IncomingMessage) {
    const read = await readJson(req);
    if ("error" in read) return read;
    const { wallets, input, labels } = read.body;
    const checkedLabels = checkLabels(labels);
    if ("error" in checkedLabels) return checkedLabels;
    return checkWallets(typeof input === "string" ? [input] : wallets, checkedLabels.labels);
  }

  function checkName(name: unknown): { name: string } | { error: string } {
    if (typeof name !== "string" || !name.trim()) return { error: "Give the Portfolio a name" };
    return { name: name.trim().slice(0, MAX_NAME) };
  }

  /** Checked Wallets as Portfolio Wallets, or an error if none are left. */
  async function portfolioWallets(raw: unknown, labels: Labels) {
    const checked = await checkWallets(raw, labels);
    if ("error" in checked) return checked;
    if (checked.wallets.length === 0) return { error: "None of these addresses is a Wallet, so there is nothing to save" };
    const wallets: PortfolioWallet[] = checked.wallets.map(({ wallet }) => ({ wallet, ...(checked.labels[wallet] && { label: checked.labels[wallet] }) }));
    return { wallets, rejected: checked.rejected };
  }

  async function createPortfolio(req: IncomingMessage, res: ServerResponse) {
    const read = await readJson(req);
    if ("error" in read) return json(res, 400, read);
    const name = checkName(read.body.name);
    if ("error" in name) return json(res, 400, name);
    const labels = checkLabels(read.body.labels);
    if ("error" in labels) return json(res, 400, labels);
    const checked = await portfolioWallets(read.body.wallets, labels.labels);
    if ("error" in checked) return json(res, 400, checked);
    const portfolio = { name: name.name, wallets: checked.wallets };
    const token = deps.portfolios.create(portfolio, deps.clock.now());
    json(res, 201, { token, link: linkFor(token), warning: LINK_WARNING, portfolio, rejected: checked.rejected });
  }

  /** Changes the name, the Wallets (with address checks) or the labels; anything left out stays as it is. */
  async function updatePortfolio(req: IncomingMessage, res: ServerResponse, id: string, current: { name: string; wallets: PortfolioWallet[] }) {
    const read = await readJson(req);
    if ("error" in read) return json(res, 400, read);
    const { name: rawName, wallets: rawWallets, labels: rawLabels } = read.body;
    let name = current.name;
    if (rawName !== undefined) {
      const checked = checkName(rawName);
      if ("error" in checked) return json(res, 400, checked);
      name = checked.name;
    }
    // Labels sent replace those of the Wallets they name; an empty label removes one.
    if (rawLabels !== undefined && (typeof rawLabels !== "object" || rawLabels === null || Array.isArray(rawLabels)))
      return json(res, 400, { error: "labels must map each Wallet to a text label" });
    const sent = (rawLabels ?? {}) as Record<string, unknown>;
    const labels = checkLabels(sent);
    if ("error" in labels) return json(res, 400, labels);
    const merged: Labels = Object.fromEntries(current.wallets.filter((w) => w.label && !(w.wallet in sent)).map((w) => [w.wallet, w.label!]));
    Object.assign(merged, labels.labels);
    let wallets: PortfolioWallet[];
    let rejected: unknown[] = [];
    if (rawWallets !== undefined) {
      const checked = await portfolioWallets(rawWallets, merged);
      if ("error" in checked) return json(res, 400, checked);
      ({ wallets, rejected } = checked);
    } else {
      wallets = current.wallets.map(({ wallet }) => ({ wallet, ...(merged[wallet] && { label: merged[wallet] }) }));
    }
    const portfolio = { name, wallets };
    deps.portfolios.update(id, portfolio);
    json(res, 200, { portfolio, rejected });
  }

  /** Routes for one Portfolio, each authorised only by the Portfolio Link token. */
  async function handlePortfolio(req: IncomingMessage, res: ServerResponse) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) return json(res, 401, { error: "Send the Portfolio Link token as a bearer credential" });
    const opened = deps.portfolios.open(auth.slice("Bearer ".length).trim());
    // A wrong, replaced or deleted link all look the same.
    if (!opened) return json(res, 404, { error: "No Portfolio for this link. It may have been replaced by a new link, or deleted." });
    const { id, portfolio } = opened;
    if (req.method === "GET" && req.url === "/api/portfolio") return json(res, 200, { portfolio });
    if (req.method === "PATCH" && req.url === "/api/portfolio") return updatePortfolio(req, res, id, portfolio);
    if (req.method === "POST" && req.url === "/api/portfolio/link") {
      const token = deps.portfolios.newLink(id);
      return json(res, 200, { token, link: linkFor(token), warning: LINK_WARNING });
    }
    if (req.method === "DELETE" && req.url === "/api/portfolio") {
      deps.portfolios.delete(id);
      res.writeHead(204);
      return res.end();
    }
    json(res, 404, { error: "Not found" });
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
    if (req.method === "POST" && req.url === "/api/portfolios") return createPortfolio(req, res);
    if (req.url === "/api/portfolio" || req.url === "/api/portfolio/link") return handlePortfolio(req, res);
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
