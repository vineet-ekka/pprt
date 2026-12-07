// Holdings: what a Wallet holds directly. SOL, tokens from both token programs, and native stake.
import type { Chain } from "../ports.js";
import { formatUnits, type Asset, type Venue } from "../venue.js";

export const SOL_MINT = "So11111111111111111111111111111111111111112";

const SOL_DECIMALS = 9;
const solAsset = (lamports: number): Asset => ({ symbol: "SOL", name: "Solana", mint: SOL_MINT, amount: formatUnits(BigInt(lamports), SOL_DECIMALS), decimals: SOL_DECIMALS });

export function createHoldingsVenue({ chain }: { chain: Chain }): Venue {
  return {
    name: "holdings",
    async read(wallet) {
      const [balance, tokens, stake] = await Promise.all([chain.balance(wallet), chain.tokenAccounts(wallet), chain.stakeAccounts(wallet)]);

      // A Wallet can hold one mint in several token accounts; add them up per mint.
      const amountByMint = new Map<string, { raw: bigint; decimals: number }>();
      for (const { mint, raw, decimals } of tokens.value) {
        if (raw === 0n) continue;
        amountByMint.set(mint, { raw: (amountByMint.get(mint)?.raw ?? 0n) + raw, decimals });
      }

      return {
        slot: Math.min(balance.slot, tokens.slot, stake.slot),
        tradingAccounts: [
          {
            address: wallet,
            kind: "wallet",
            id: "Wallet",
            assets: [
              solAsset(balance.value),
              ...[...amountByMint].map(([mint, { raw, decimals }]) => ({ symbol: null, name: null, mint, amount: formatUnits(raw, decimals), decimals })),
            ],
          },
          // The whole balance counts, rent reserve included: it all comes back to the Wallet on withdrawal.
          ...stake.value.map(({ address, lamports }) => ({
            address,
            kind: "stake",
            id: `Stake account ${address.slice(0, 4)}…${address.slice(-4)}`,
            assets: [solAsset(lamports)],
          })),
        ],
      };
    },
  };
}
