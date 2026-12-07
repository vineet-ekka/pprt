import { createAppServer } from "./app.js";
import { createHttpRpc } from "./rpc.js";
import { createJupiterTokens } from "./jupiter.js";
import { createHoldingsVenue } from "./venues/holdings.js";
import { createFakeVenue, demoAccounts } from "./venues/fake.js";

// Settings such as RPC_URL and JUPITER_API_KEY can live in a .env file (see .env.example).
try {
  process.loadEnvFile();
} catch {
  // No .env file: use the environment as it is.
}

const rpcUrl = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const port = Number(process.env.PORT ?? 3000);

const rpc = createHttpRpc(rpcUrl);
// FAKE_VENUE=1 adds a made-up Venue with Trading Accounts, to see several Venues on the page.
const venues = [createHoldingsVenue({ rpc }), ...(process.env.FAKE_VENUE === "1" ? [createFakeVenue({ accounts: demoAccounts })] : [])];

createAppServer({
  rpc,
  venues,
  tokens: createJupiterTokens({ apiKey: process.env.JUPITER_API_KEY }),
  clock: { now: () => Date.now() },
}).listen(port, () => console.log(`Listening on http://localhost:${port}`));
