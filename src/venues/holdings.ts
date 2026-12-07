// Holdings: what a Wallet holds directly. SOL plus tokens from both token programs (stake comes in ticket 04).
import type { SolanaRpc } from "../ports.js";
import { formatUnits, type Asset, type Venue, type VenueStatus } from "../venue.js";

export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

const SOL_DECIMALS = 9;

interface ParsedTokenAccounts {
  context: { slot: number };
  value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } } } }[];
}

export function createHoldingsVenue({ rpc }: { rpc: SolanaRpc }): Venue {
  let status: VenueStatus = "green";

  const tokenAccounts = (wallet: string, programId: string) =>
    rpc.call<ParsedTokenAccounts>("getTokenAccountsByOwner", [
      wallet,
      { programId },
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]);

  return {
    name: "holdings",
    async discover(wallet) {
      return [{ address: wallet, kind: "wallet", id: "Wallet" }];
    },
    async read(wallet, tradingAccounts) {
      try {
        const [balance, classic, token2022] = await Promise.all([
          rpc.call<{ context: { slot: number }; value: number }>("getBalance", [wallet, { commitment: "confirmed" }]),
          tokenAccounts(wallet, TOKEN_PROGRAM),
          tokenAccounts(wallet, TOKEN_2022_PROGRAM),
        ]);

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
          { symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: formatUnits(BigInt(balance.value), SOL_DECIMALS), decimals: SOL_DECIMALS },
          ...[...amountByMint].map(([mint, { raw, decimals }]) => ({ symbol: null, name: null, mint, amount: formatUnits(raw, decimals), decimals })),
        ];
        status = "green";
        return {
          slot: Math.min(balance.context.slot, classic.context.slot, token2022.context.slot),
          tradingAccounts: tradingAccounts.map((a) => ({ ...a, assets: assets.map((asset) => ({ ...asset })) })),
        };
      } catch (err) {
        status = "red";
        throw err;
      }
    },
    status: () => status,
  };
}
