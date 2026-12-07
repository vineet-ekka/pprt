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
  update(id: string, portfolio: Portfolio): void;
  /** Replaces the stored secret hash, so earlier tokens stop working; returns the new token. */
  newLink(id: string): string;
  delete(id: string): void;
  /** Every stored row, for tests that check what is kept. */
  dumpForTest(): unknown;
}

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
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS portfolio_wallets (
      portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
      sort_order INTEGER NOT NULL,
      wallet TEXT NOT NULL,
      label TEXT,
      PRIMARY KEY (portfolio_id, wallet)
    );
  `);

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
        db.prepare("INSERT INTO portfolios (id, name, secret_hash, created_at) VALUES (?, ?, ?, ?)").run(id, portfolio.name, hash(secret), now);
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
      const rows = db.prepare("SELECT wallet, label FROM portfolio_wallets WHERE portfolio_id = ? ORDER BY sort_order").all(id) as {
        wallet: string;
        label: string | null;
      }[];
      return { id, portfolio: { name: row.name, wallets: rows.map((r) => ({ wallet: r.wallet, ...(r.label && { label: r.label }) })) } };
    },
    update(id, portfolio) {
      transaction(() => {
        db.prepare("UPDATE portfolios SET name = ? WHERE id = ?").run(portfolio.name, id);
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
    dumpForTest() {
      return {
        portfolios: db.prepare("SELECT * FROM portfolios").all(),
        wallets: db.prepare("SELECT * FROM portfolio_wallets").all(),
      };
    },
  };
}
