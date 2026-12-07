import { createAppServer } from "./app.js";
import { createHttpRpc } from "./rpc.js";
import { createRpcChain } from "./chain.js";
import { createJupiterTokens } from "./jupiter.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { openPortfolioStore } from "./portfolios.js";
import { createFakeVenue, demoAccounts } from "./venues/fake.js";

// Settings such as RPC_URL and JUPITER_API_KEY can live in a .env file (see .env.example).
try {
  process.loadEnvFile();
} catch {
  // No .env file: use the environment as it is.
}

const rpcUrl = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const port = Number(process.env.PORT ?? 3000);
// Saved Portfolios live in one SQLite file.
const dbPath = process.env.DB_PATH ?? "portfolios.db";

const chain = createRpcChain(createHttpRpc(rpcUrl));
// FAKE_VENUE=1 adds a made-up Venue with Trading Accounts, to see several Venues on the page.
const venues = [createHoldingsVenue({ chain }), ...(process.env.FAKE_VENUE === "1" ? [createFakeVenue({ accounts: demoAccounts })] : [])];

const app = createAppServer({
  chain,
  venues,
  tokens: createJupiterTokens({ apiKey: process.env.JUPITER_API_KEY }),
  clock: { now: () => Date.now() },
  portfolios: openPortfolioStore(dbPath),
});
app.listen(port, () => console.log(`Listening on http://localhost:${port}`));
// Background refresh: each run takes Snapshots of the saved Portfolios that are due (every 5 minutes each).
const runRefresh = () => app.refreshDue().catch((err) => console.error("Background refresh failed:", err));
runRefresh();
setInterval(runRefresh, 30_000);
