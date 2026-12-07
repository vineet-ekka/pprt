// Address checks (spec 1.1, "Address checks"): parse the pasted text, then sort each address into a Wallet or a rejection.
import type { SolanaRpc } from "./ports.js";
import { TOKEN_PROGRAM, TOKEN_2022_PROGRAM } from "./venues/holdings.js";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const MAX_WALLETS = 20;

export function decodeBase58(s: string): Uint8Array | null {
  if (!s) return null;
  let n = 0n;
  for (const ch of s) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const ch of s) {
    if (ch !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

export function encodeBase58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) + BigInt(b);
  let s = "";
  while (n > 0n) {
    s = ALPHABET[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}

/** Why a string is not a Base58 address of 32 bytes, or null if it is one. */
function formatProblem(s: string): string | null {
  if (s.length > 44) return "Too long to be a Solana address";
  const bytes = decodeBase58(s);
  if (!bytes) return "Not Base58: contains characters a Solana address can't have (0, O, I, l or symbols)";
  if (bytes.length !== 32) return `Decodes to ${bytes.length} bytes; a Solana address is 32 bytes`;
  return null;
}

/** Splits pasted text on commas, spaces and new lines, dropping duplicates and keeping the first order. */
export function parseAddresses(input: string[]): string[] {
  return [...new Set(input.flatMap((s) => s.split(/[\s,]+/)).filter(Boolean))];
}

export interface Rejected {
  address: string;
  reason: string;
}

export interface CheckedWallet {
  wallet: string;
  /** Set when the entered address was replaced by this Wallet. */
  note?: string;
  /** The address entered, when it was replaced by this Wallet. */
  entered?: string;
  /** Set when the Wallet looks unused, or could not be checked. */
  warning?: string;
}

/** Splits addresses by Base58 format alone (check 1), before any RPC call. */
export function checkFormat(addresses: string[]): { valid: string[]; rejected: Rejected[] } {
  const valid: string[] = [];
  const rejected: Rejected[] = [];
  for (const address of addresses) {
    const reason = formatProblem(address);
    if (reason) rejected.push({ address, reason });
    else valid.push(address);
  }
  return { valid, rejected };
}

interface AccountInfo {
  owner: string;
  lamports: number;
  data: { parsed?: { type?: string; info?: { owner?: string } } } | unknown[];
}

/** Checks 2–4 for one well-formed address. */
export async function checkAddress(rpc: SolanaRpc, address: string): Promise<CheckedWallet | Rejected> {
  let account: AccountInfo | null;
  try {
    ({ value: account } = await rpc.call<{ value: AccountInfo | null }>("getAccountInfo", [address, { encoding: "jsonParsed" }]));
  } catch {
    return { wallet: address, warning: "Couldn't check this address; showing it as a Wallet" };
  }
  if (account === null) {
    const history = await rpc.call<unknown[]>("getSignaturesForAddress", [address, { limit: 1 }]).catch(() => null);
    if (history?.length === 0) return { wallet: address, warning: "This Wallet has no balance and no history. Check the address is right." };
    return { wallet: address };
  }
  const parsed = Array.isArray(account.data) ? undefined : account.data.parsed;
  // A Wallet holds no data; a System-owned account with data (a nonce account) is not a Wallet.
  if (account.owner === SYSTEM_PROGRAM && !parsed) return { wallet: address };
  if (account.owner === SYSTEM_PROGRAM) return { address, reason: "This is a nonce account, not a Wallet." };
  const isTokenProgram = account.owner === TOKEN_PROGRAM || account.owner === TOKEN_2022_PROGRAM;
  if (isTokenProgram && parsed?.type === "account" && parsed.info?.owner)
    return { wallet: parsed.info.owner, entered: address, note: `You entered token account ${address}; it was replaced by the Wallet that owns it.` };
  if (isTokenProgram && parsed?.type === "mint")
    return { address, reason: "This is a token mint, not a Wallet." };
  return { address, reason: `This account is owned by program ${account.owner}, so it is not a Wallet.` };
}

/** Checks every address, then drops Wallets already listed (a token account may resolve to a Wallet also entered). */
export async function checkAddresses(rpc: SolanaRpc, addresses: string[]): Promise<{ wallets: CheckedWallet[]; rejected: Rejected[] }> {
  const results = await Promise.all(addresses.map((a) => checkAddress(rpc, a)));
  const byWallet = new Map<string, CheckedWallet>();
  const rejected: Rejected[] = [];
  for (const r of results) {
    if ("reason" in r) rejected.push(r);
    else {
      const seen = byWallet.get(r.wallet);
      if (!seen) byWallet.set(r.wallet, r);
      else if (r.note && !seen.note) Object.assign(seen, { note: r.note, entered: r.entered });
    }
  }
  return { wallets: [...byWallet.values()], rejected };
}
