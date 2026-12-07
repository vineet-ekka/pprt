// Saved Portfolios in SQLite. A Portfolio Link carries "<id>.<secret>"; only a hash of the secret is stored,
// so a leaked database doesn't reveal working links.
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export interface PortfolioWallet {
  wallet: string;
  label?: string;
}

export interface Portfolio {
  name: string;
  wallets: PortfolioWallet[];
}

export interface PortfolioStore {
  /** Saves a new Portfolio; returns the token for its Portfolio Link. */
  create(portfolio: Portfolio, now: number): string;
  /** The Portfolio a token opens, with its id, or undefined if the token is wrong, old or deleted. */
  open(token: string): { id: string; portfolio: Portfolio } | undefined;
  /** Changes a Portfolio; `now` marks it changed, so its next Snapshot is taken soon. */
  update(id: string, portfolio: Portfolio, now: number): void;
  /** Replaces the stored secret hash, so earlier tokens stop working; returns the new token. */
  newLink(id: string): string;
  delete(id: string): void;
  /** Records that the Portfolio was opened, so its background refresh keeps running (or resumes). */
  markOpened(id: string, now: number): void;
  /** Stores a refresh's Snapshot. Only the latest Snapshot keeps full detail; older ones keep totals only. */
  saveSnapshot(id: string, snapshot: Snapshot): void;
  latestSnapshot(id: string): Snapshot | undefined;
  /** Every Snapshot's totals, oldest first, for the value history chart. */
  history(id: string): { takenAt: number; totals: unknown }[];
  /**
   * Thins out history for every Portfolio: Snapshots taken before `reduceBefore` are cut to the last one in each
   * clock hour, and those taken before `deleteBefore` are deleted. A Portfolio's latest Snapshot is always kept.
   */
  prune(opts: { reduceBefore: number; deleteBefore: number }): void;
  /**
   * Portfolios to refresh now: opened after `openedAfter`, and with no Snapshot, a Snapshot taken at or before
   * `takenBefore`, or a change since their latest Snapshot.
   */
  dueForRefresh(opts: { takenBefore: number; openedAfter: number }): { id: string; portfolio: Portfolio }[];
  /** Every stored row, for tests that check what is kept. */
  dumpForTest(): unknown;
}

/** A Portfolio's figures at one refresh: `detail` is the full view (Wallets and combined), `totals` the summary kept for history. */
export interface Snapshot {
  takenAt: number;
  totals: unknown;
  detail: unknown;
}

const HOUR_MS = 3_600_000;
const hash = (secret: string) => createHash("sha256").update(secret).digest();
const newSecret = () => randomBytes(32).toString("base64url");
const tokenFor = (id: string, secret: string) => `${id}.${secret}`;

export function openPortfolioStore(path: string): PortfolioStore {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS portfolios (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      secret_hash BLOB NOT NULL,
      created_at INTEGER NOT NULL,
      opened_at INTEGER NOT NULL DEFAULT 0,
      changed_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS portfolio_wallets (
      portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL,
      wallet TEXT NOT NULL,
      label TEXT,
      PRIMARY KEY (portfolio_id, wallet)
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
      taken_at INTEGER NOT NULL,
      totals TEXT NOT NULL,
      detail TEXT,
      PRIMARY KEY (portfolio_id, taken_at)
    );
  `);
  // Databases made before background refresh lack these columns.
  const columns = (db.prepare("PRAGMA table_info(portfolios)").all() as { name: string }[]).map((c) => c.name);
  // Their last open is unknown, so they count as opened now and get the full 30 days before pausing.
  for (const col of ["opened_at", "changed_at"])
    if (!columns.includes(col)) {
      db.exec(`ALTER TABLE portfolios ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
      if (col === "opened_at") db.prepare("UPDATE portfolios SET opened_at = ?").run(Date.now());
    }

  function readWallets(id: string): PortfolioWallet[] {
    const rows = db.prepare("SELECT wallet, label FROM portfolio_wallets WHERE portfolio_id = ? ORDER BY sort_order").all(id) as {
      wallet: string;
      label: string | null;
    }[];
    return rows.map((r) => ({ wallet: r.wallet, ...(r.label && { label: r.label }) }));
  }

  function writeWallets(id: string, wallets: PortfolioWallet[]) {
    db.prepare("DELETE FROM portfolio_wallets WHERE portfolio_id = ?").run(id);
    const insert = db.prepare("INSERT INTO portfolio_wallets (portfolio_id, sort_order, wallet, label) VALUES (?, ?, ?, ?)");
    wallets.forEach((w, i) => insert.run(id, i, w.wallet, w.label ?? null));
  }

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN");
    try {
      const out = fn();
      db.exec("COMMIT");
      return out;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  return {
    create(portfolio, now) {
      const id = randomBytes(9).toString("base64url");
      const secret = newSecret();
      transaction(() => {
        db.prepare("INSERT INTO portfolios (id, name, secret_hash, created_at, opened_at, changed_at) VALUES (?, ?, ?, ?, ?, ?)")
          .run(id, portfolio.name, hash(secret), now, now, now);
        writeWallets(id, portfolio.wallets);
      });
      return tokenFor(id, secret);
    },
    open(token) {
      const [id, secret, ...rest] = token.split(".");
      if (!id || !secret || rest.length) return undefined;
      const row = db.prepare("SELECT name, secret_hash FROM portfolios WHERE id = ?").get(id) as
        | { name: string; secret_hash: Uint8Array }
        | undefined;
      if (!row || !timingSafeEqual(Buffer.from(row.secret_hash), hash(secret))) return undefined;
      return { id, portfolio: { name: row.name, wallets: readWallets(id) } };
    },
    update(id, portfolio, now) {
      transaction(() => {
        db.prepare("UPDATE portfolios SET name = ?, changed_at = ? WHERE id = ?").run(portfolio.name, now, id);
        writeWallets(id, portfolio.wallets);
      });
    },
    newLink(id) {
      const secret = newSecret();
      db.prepare("UPDATE portfolios SET secret_hash = ? WHERE id = ?").run(hash(secret), id);
      return tokenFor(id, secret);
    },
    delete(id) {
      db.prepare("DELETE FROM portfolios WHERE id = ?").run(id);
    },
    markOpened(id, now) {
      db.prepare("UPDATE portfolios SET opened_at = MAX(opened_at, ?) WHERE id = ?").run(now, id);
    },
    saveSnapshot(id, { takenAt, totals, detail }) {
      transaction(() => {
        db.prepare("UPDATE snapshots SET detail = NULL WHERE portfolio_id = ?").run(id);
        db.prepare("INSERT OR REPLACE INTO snapshots (portfolio_id, taken_at, totals, detail) VALUES (?, ?, ?, ?)")
          .run(id, takenAt, JSON.stringify(totals), JSON.stringify(detail));
      });
    },
    latestSnapshot(id) {
      const row = db.prepare("SELECT taken_at, totals, detail FROM snapshots WHERE portfolio_id = ? ORDER BY taken_at DESC LIMIT 1").get(id) as
        | { taken_at: number; totals: string; detail: string | null }
        | undefined;
      return row && { takenAt: row.taken_at, totals: JSON.parse(row.totals), detail: row.detail === null ? null : JSON.parse(row.detail) };
    },
    history(id) {
      const rows = db.prepare("SELECT taken_at, totals FROM snapshots WHERE portfolio_id = ? ORDER BY taken_at").all(id) as {
        taken_at: number;
        totals: string;
      }[];
      return rows.map((r) => ({ takenAt: r.taken_at, totals: JSON.parse(r.totals) }));
    },
    prune({ reduceBefore, deleteBefore }) {
      const notLatest = "taken_at < (SELECT MAX(taken_at) FROM snapshots l WHERE l.portfolio_id = s.portfolio_id)";
      transaction(() => {
        db.prepare(`DELETE FROM snapshots AS s WHERE taken_at < ? AND ${notLatest}`).run(deleteBefore);
        // Within each hour before the cutoff, keep only the last Snapshot.
        db.prepare(`
          DELETE FROM snapshots AS s WHERE taken_at < ? AND taken_at < (
            SELECT MAX(h.taken_at) FROM snapshots h
            WHERE h.portfolio_id = s.portfolio_id AND h.taken_at < ? AND h.taken_at / ${HOUR_MS} = s.taken_at / ${HOUR_MS}
          )
        `).run(reduceBefore, reduceBefore);
      });
    },
    dueForRefresh({ takenBefore, openedAfter }) {
      const rows = db.prepare(`
        SELECT p.id, p.name FROM portfolios p
        LEFT JOIN (SELECT portfolio_id, MAX(taken_at) AS taken_at FROM snapshots GROUP BY portfolio_id) s ON s.portfolio_id = p.id
        WHERE p.opened_at > ? AND (s.taken_at IS NULL OR s.taken_at <= ? OR s.taken_at < p.changed_at)
        ORDER BY s.taken_at IS NOT NULL, s.taken_at
      `).all(openedAfter, takenBefore) as { id: string; name: string }[];
      return rows.map((r) => ({ id: r.id, portfolio: { name: r.name, wallets: readWallets(r.id) } }));
    },
    dumpForTest() {
      return {
        portfolios: db.prepare("SELECT * FROM portfolios").all(),
        wallets: db.prepare("SELECT * FROM portfolio_wallets").all(),
        snapshots: db.prepare("SELECT * FROM snapshots").all(),
      };
    },
  };
}
