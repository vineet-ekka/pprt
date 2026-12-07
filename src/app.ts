import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import type { Clock, SolanaRpc, TokenInfo, TokenInfoService } from "./ports.js";
import type { PricedAsset, Venue, VenueResult } from "./venue.js";
import { assetsOf, combine, sumUsd } from "./combine.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { FRESH_MS, agedStatus, venueStatus } from "./status.js";
import type { Portfolio, PortfolioStore, PortfolioWallet, Snapshot } from "./portfolios.js";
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
const withLabels = (wallets: string[], labels: Labels): PortfolioWallet[] =>
  wallets.map((wallet) => ({ wallet, ...(labels[wallet] && { label: labels[wallet] }) }));

/** Saved Portfolios get a new Snapshot this often... */
export const REFRESH_EVERY_MS = 5 * 60_000;
/** ...until nobody has opened them for this long. */
export const PAUSE_AFTER_MS = 30 * 24 * 60 * 60_000;

/** Snapshots older than this are reduced to one an hour... */
export const HOURLY_AFTER_MS = 7 * 24 * 60 * 60_000;
/** ...and deleted once older than this (except each Portfolio's latest). */
export const HISTORY_KEPT_MS = 365 * 24 * 60 * 60_000;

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

  function withTotals<W extends { venues: VenueResult[] }>(w: W) {
    for (const v of w.venues) v.totalUsd = sumUsd(assetsOf([v]));
    return { ...w, totalUsd: sumUsd(assetsOf(w.venues)) };
  }

  /** Reads Wallets and prices every asset in one token lookup, so the whole view uses prices taken together. */
  async function readView(checked: CheckedWallet[], labels: Labels) {
    const tip = readTip();
    const read = await Promise.all(checked.map((w) => readWallet(w, labels, tip)));
    await createPricer()(read.flatMap((w) => assetsOf(w.venues)));
    const wallets = read.map(withTotals);
    return { wallets, combined: combine(wallets) };
  }

  /** Takes a Snapshot of one saved Portfolio. */
  async function takeSnapshot(id: string, portfolio: Portfolio) {
    const takenAt = deps.clock.now();
    const labels: Labels = Object.fromEntries(portfolio.wallets.filter((w) => w.label).map((w) => [w.wallet, w.label!]));
    const view = await readView(portfolio.wallets.map((w) => ({ wallet: w.wallet })), labels);
    const totals = {
      totalUsd: view.combined.totalUsd,
      wallets: view.wallets.map((w) => ({ wallet: w.wallet, totalUsd: w.totalUsd, venues: w.venues.map((v) => ({ venue: v.venue, totalUsd: v.totalUsd })) })),
    };
    deps.portfolios.saveSnapshot(id, { takenAt, totals, detail: view });
  }

  let running: Promise<void> | undefined;
  /**
   * Refreshes every saved Portfolio that is due: opened in the last 30 days, and with no Snapshot, one
   * 5 minutes old, or a change since. A run already in progress is joined rather than started twice.
   */
  function refreshDue(): Promise<void> {
    running ??= (async () => {
      const now = deps.clock.now();
      const due = deps.portfolios.dueForRefresh({ takenBefore: now - REFRESH_EVERY_MS, openedAfter: now - PAUSE_AFTER_MS });
      // One at a time keeps the load on the RPC and Jupiter steady.
      for (const { id, portfolio } of due) await takeSnapshot(id, portfolio).catch((err) => console.error(`Refresh of ${id} failed:`, err));
      const after = deps.clock.now();
      deps.portfolios.prune({ reduceBefore: after - HOURLY_AFTER_MS, deleteBefore: after - HISTORY_KEPT_MS });
    })().finally(() => (running = undefined));
    return running;
  }

  /** The latest Snapshot as of now, with each Venue Status aged to match. */
  function snapshotView(snapshot: Snapshot | undefined) {
    if (!snapshot?.detail) return null;
    const now = deps.clock.now();
    const view = snapshot.detail as Awaited<ReturnType<typeof readView>>;
    for (const w of view.wallets) for (const v of w.venues) v.status = agedStatus({ status: v.status, fetchedAt: v.fetchedAt, now });
    return { takenAt: snapshot.takenAt, ...view };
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
    return { wallets: withLabels(checked.wallets.map((w) => w.wallet), checked.labels), rejected: checked.rejected };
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
  async function updatePortfolio(req: IncomingMessage, res: ServerResponse, id: string, current: Portfolio) {
    const read = await readJson(req);
    if ("error" in read) return json(res, 400, read);
    const { name: rawName, wallets: rawWallets, labels: rawLabels } = read.body;
    let name = current.name;
    if (rawName !== undefined) {
      const checked = checkName(rawName);
      if ("error" in checked) return json(res, 400, checked);
      name = checked.name;
    }
    const labels = checkLabels(rawLabels);
    if ("error" in labels) return json(res, 400, labels);
    // With Wallets, the labels sent are the full set (as the page sends them), so a cleared label goes.
    // Without Wallets, they change only the Wallets they name, and an empty label removes one.
    if (rawWallets !== undefined) {
      const checked = await portfolioWallets(rawWallets, labels.labels);
      if ("error" in checked) return json(res, 400, checked);
      const portfolio = { name, wallets: checked.wallets };
      deps.portfolios.update(id, portfolio, deps.clock.now());
      return json(res, 200, { portfolio, rejected: checked.rejected });
    }
    const sent = (rawLabels ?? {}) as Record<string, unknown>;
    const kept: Labels = Object.fromEntries(current.wallets.filter((w) => w.label && !(w.wallet in sent)).map((w) => [w.wallet, w.label!]));
    const wallets = withLabels(current.wallets.map((w) => w.wallet), { ...kept, ...labels.labels });
    const portfolio = { name, wallets };
    deps.portfolios.update(id, portfolio, deps.clock.now());
    json(res, 200, { portfolio, rejected: [] });
  }

  /** Routes for one Portfolio, each authorised only by the Portfolio Link token. */
  async function handlePortfolio(req: IncomingMessage, res: ServerResponse) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) return json(res, 401, { error: "Send the Portfolio Link token as a bearer credential" });
    const opened = deps.portfolios.open(auth.slice("Bearer ".length).trim());
    // A wrong, replaced or deleted link all look the same.
    if (!opened) return json(res, 404, { error: "No Portfolio for this link. It may have been replaced by a new link, or deleted." });
    const { id, portfolio } = opened;
    if (req.method === "GET" && req.url === "/api/portfolio") {
      // Opening keeps the background refresh going, or resumes it after a 30-day pause.
      deps.portfolios.markOpened(id, deps.clock.now());
      return json(res, 200, { portfolio, snapshot: snapshotView(deps.portfolios.latestSnapshot(id)) });
    }
    if (req.method === "GET" && req.url === "/api/portfolio/history") {
      const points = deps.portfolios.history(id).map((s) => ({ takenAt: s.takenAt, ...(s.totals as object) }));
      return json(res, 200, { points });
    }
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
      // The freshness rule lives in src/status.ts; the page is given it rather than keeping its own copy.
      return res.end((await readFile(PAGE, "utf8")).replace("__FRESH_MS__", String(FRESH_MS)));
    }
    if (req.method === "POST" && req.url === "/api/view") {
      const parsed = await parseRequest(req);
      if ("error" in parsed) return json(res, 400, { error: parsed.error });
      const { wallets, combined } = await readView(parsed.wallets, parsed.labels);
      return json(res, 200, { wallets, rejected: parsed.rejected, combined });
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
          const wallet = withTotals(read);
          send({ type: "wallet", wallet });
          return wallet;
        }),
      );
      send({ type: "done", combined: combine(done) });
      return res.end();
    }
    if (req.method === "POST" && req.url === "/api/portfolios") return createPortfolio(req, res);
    if (req.url === "/api/portfolio" || req.url === "/api/portfolio/link" || req.url === "/api/portfolio/history")
      return handlePortfolio(req, res);
    json(res, 404, { error: "Not found" });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (res.headersSent) return res.end(JSON.stringify({ type: "error", error: String(err?.message ?? err) }) + "\n");
      json(res, 500, { error: String(err?.message ?? err) });
    });
  });
  return Object.assign(server, { refreshDue });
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
