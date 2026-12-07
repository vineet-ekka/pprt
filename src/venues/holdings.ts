// Holdings: what a Wallet holds directly. SOL, tokens from both token programs, and native stake.
import type { SolanaRpc } from "../ports.js";
import { formatUnits, type Asset, type Venue } from "../venue.js";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const STAKE_PROGRAM = "Stake11111111111111111111111111111111111111";

const SOL_DECIMALS = 9;
const solAsset = (lamports: number): Asset => ({ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: formatUnits(BigInt(lamports), SOL_DECIMALS), decimals: SOL_DECIMALS });
/** Where the withdraw authority sits in a stake account: 4-byte state tag, 8-byte rent reserve, 32-byte staker. */
const WITHDRAWER_OFFSET = 44;

interface StakeAccounts {
  context: { slot: number };
  value: { pubkey: string; account: { lamports: number } }[];
}

interface ParsedTokenAccounts {
  context: { slot: number };
  value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } }[];
}

export function createHoldingsVenue({ rpc }: { rpc: SolanaRpc }): Venue {
  const tokenAccounts = (wallet: string, programId: string) =>
    rpc.call<ParsedTokenAccounts>("getTokenAccountsByOwner", [
      wallet,
      { programId },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]);

  // Native stake: stake accounts whose withdraw authority is the Wallet (spec 1.1).
  const stakeAccounts = (wallet: string) =>
    rpc.call<StakeAccounts>("getProgramAccounts", [
      STAKE_PROGRAM,
      { encoding: "jsonParsed", commitment: "confirmed", withContext: true, filters: [{ memcmp: { offset: WITHDRAWER_OFFSET, bytes: wallet } }] },
    ]);

  return {
    name: "holdings",
    async discover(wallet) {
      const stake = await stakeAccounts(wallet);
      return [
        { address: wallet, kind: "wallet", id: "Wallet" },
        ...stake.value.map(({ pubkey }) => ({ address: pubkey, kind: "stake", id: `Stake account ${pubkey.slice(0, 4)}…${pubkey.slice(-4)}` })),
      ];
    },
    async read(wallet, tradingAccounts) {
      const [balance, classic, token2022, stake] = await Promise.all([
        rpc.call<{ context: { slot: number }; value: number }>("getBalance", [wallet, { commitment: "confirmed" }]),
        tokenAccounts(wallet, TOKEN_PROGRAM),
        tokenAccounts(wallet, TOKEN_2022_PROGRAM),
        stakeAccounts(wallet),
      ]);
      // The whole balance counts, rent reserve included: it all comes back to the Wallet on withdrawal.
      const stakeLamports = new Map(stake.value.map(({ pubkey, account }) => [pubkey, account.lamports]));

      // A Wallet can hold one mint in several token accounts; add them up per mint.
      const amountByMint = new Map<string, { raw: bigint; decimals: number }>();
      for (const tokenAccount of [...classic.value, ...token2022.value]) {
        const { mint, tokenAmount } = tokenAccount.account.data.parsed.info;
        const raw = BigInt(tokenAmount.amount);
        if (raw === 0n) continue;
        const sofar = amountByMint.get(mint);
        amountByMint.set(mint, { raw: (sofar?.raw ?? 0n) + raw, decimals: tokenAmount.decimals });
      }

      const assets: Asset[] = [
        solAsset(balance.value),
        ...[...amountByMint].map(([mint, { raw, decimals }]) => ({ symbol: null, name: null, mint, amount: formatUnits(raw, decimals), decimals })),
      ];
      return {
        slot: Math.min(balance.context.slot, classic.context.slot, token2022.context.slot, stake.context.slot),
        tradingAccounts: tradingAccounts.map((a) => {
          if (a.kind !== "stake") return { ...a, assets: assets.map((asset) => ({ ...asset })) };
          // A stake account closed since discovery holds nothing.
          const lamports = stakeLamports.get(a.address) ?? 0;
          return { ...a, assets: lamports ? [solAsset(lamports)] : [] };
        }),
      };
    },
  };
}
