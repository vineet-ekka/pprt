// The Chain adapter over Solana JSON-RPC: every wire format (methods, encodings, filters, program IDs) lives here.
import type { AccountKind, Chain, SolanaRpc } from "./ports.js";

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const STAKE_PROGRAM = "Stake11111111111111111111111111111111111111";

/** Where the withdraw authority sits in a stake account: 4-byte state tag, 8-byte rent reserve, 32-byte staker. */
const WITHDRAWER_OFFSET = 44;

interface ParsedTokenAccounts {
  context: { slot: number };
  value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } }[];
}

interface StakeAccounts {
  context: { slot: number };
  value: { pubkey: string; account: { lamports: number } }[];
}

interface AccountInfo {
  owner: string;
  data: { parsed?: { type?: string; info?: { owner?: string } } } | unknown[];
}

export function createRpcChain(rpc: SolanaRpc): Chain {
  const tokenAccountsIn = (wallet: string, programId: string) =>
    rpc.call<ParsedTokenAccounts>("getTokenAccountsByOwner", [wallet, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }]);

  return {
    async balance(wallet) {
      const { context, value } = await rpc.call<{ context: { slot: number }; value: number }>("getBalance", [wallet, { commitment: "confirmed" }]);
      return { slot: context.slot, value };
    },

    async tokenAccounts(wallet) {
      const [classic, token2022] = await Promise.all([tokenAccountsIn(wallet, TOKEN_PROGRAM), tokenAccountsIn(wallet, TOKEN_2022_PROGRAM)]);
      return {
        slot: Math.min(classic.context.slot, token2022.context.slot),
        value: [...classic.value, ...token2022.value].map(({ account }) => {
          const { mint, tokenAmount } = account.data.parsed.info;
          return { mint, raw: BigInt(tokenAmount.amount), decimals: tokenAmount.decimals };
        }),
      };
    },

    async stakeAccounts(wallet) {
      const { context, value } = await rpc.call<StakeAccounts>("getProgramAccounts", [
        STAKE_PROGRAM,
        { encoding: "jsonParsed", commitment: "confirmed", withContext: true, filters: [{ memcmp: { offset: WITHDRAWER_OFFSET, bytes: wallet } }] },
      ]);
      return { slot: context.slot, value: value.map(({ pubkey, account }) => ({ address: pubkey, lamports: account.lamports })) };
    },

    async account(address): Promise<AccountKind> {
      const { value: account } = await rpc.call<{ value: AccountInfo | null }>("getAccountInfo", [address, { encoding: "jsonParsed" }]);
      if (account === null) return { kind: "missing" };
      const parsed = Array.isArray(account.data) ? undefined : account.data.parsed;
      // A Wallet holds no data; a System-owned account with data is a nonce account.
      if (account.owner === SYSTEM_PROGRAM) return parsed ? { kind: "nonce" } : { kind: "wallet" };
      const isTokenProgram = account.owner === TOKEN_PROGRAM || account.owner === TOKEN_2022_PROGRAM;
      if (isTokenProgram && parsed?.type === "account" && parsed.info?.owner) return { kind: "token-account", wallet: parsed.info.owner };
      if (isTokenProgram && parsed?.type === "mint") return { kind: "mint" };
      return { kind: "program-owned", owner: account.owner };
    },

    async hasHistory(address) {
      const signatures = await rpc.call<unknown[]>("getSignaturesForAddress", [address, { limit: 1 }]);
      return signatures.length > 0;
    },

    tip: () => rpc.call<number>("getSlot", [{ commitment: "confirmed" }]),
  };
}
