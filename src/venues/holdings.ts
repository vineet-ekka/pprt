// Holdings: what a Wallet holds directly. For now, SOL only (tokens and stake come in tickets 03-04).
import type { SolanaRpc } from "../ports.js";
import { formatUnits, type Venue, type VenueStatus } from "../venue.js";

export const SOL_MINT = "So11111111111111111111111111111111111111112";

export function createHoldingsVenue({ rpc }: { rpc: SolanaRpc }): Venue {
  let status: VenueStatus = "green";
  return {
    name: "holdings",
    async discover(wallet) {
      return [{ address: wallet, kind: "wallet" }];
    },
    async read(wallet, accounts) {
      try {
        const res = await rpc.call<{ context: { slot: number }; value: number }>("getBalance", [
          wallet,
          { commitment: "confirmed" },
        ]);
        status = "green";
        return {
          slot: res.context.slot,
          tradingAccounts: accounts.map((a) => ({
            ...a,
            assets: [{ symbol: "SOL", mint: SOL_MINT, amount: formatUnits(BigInt(res.value), 9), decimals: 9 }],
          })),
        };
      } catch (err) {
        status = "red";
        throw err;
      }
    },
    status: () => status,
  };
}
