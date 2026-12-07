import { createAppServer } from "./app.js";
import { createHttpRpc } from "./rpc.js";
import { createJupiterPrices } from "./prices.js";

const rpcUrl = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const port = Number(process.env.PORT ?? 3000);

createAppServer({
  rpc: createHttpRpc(rpcUrl),
  prices: createJupiterPrices(),
  clock: { now: () => Date.now() },
}).listen(port, () => console.log(`Listening on http://localhost:${port}`));
