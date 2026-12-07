// PROTOTYPE — throwaway. Question: does Drift Subaccount discovery and reading
// work on the public Solana RPC, or do we need a paid RPC from day one?
// Run: npx tsx prototype/rpc-check.PROTOTYPE.ts [wallet]
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import {
  BulkAccountLoader, DRIFT_PROGRAM_ID, DriftClient, User, Wallet,
  convertToNumber, QUOTE_PRECISION, PRICE_PRECISION, BASE_PRECISION,
  getUserAccountPublicKeySync, getUserStatsAccountPublicKey, getUserFilter,
} from '@drift-labs/sdk';

const RPC = process.env.RPC_URL ?? 'https://api.mainnet-beta.solana.com';
const conn = new Connection(RPC, 'confirmed');
const programId = new PublicKey(DRIFT_PROGRAM_ID);

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
  const t = Date.now();
  try {
    const r = await fn();
    console.log(`✅ ${name} (${Date.now() - t} ms)`);
    return r;
  } catch (e: any) {
    console.log(`❌ ${name} (${Date.now() - t} ms): ${String(e?.message ?? e).slice(0, 200)}`);
    return undefined;
  }
}

async function findActiveWallet(): Promise<PublicKey | undefined> {
  const sigs = await conn.getSignaturesForAddress(programId, { limit: 25 });
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0 });
    const payer = tx?.transaction.message.getAccountKeys().get(0);
    if (!payer) continue;
    const stats = await conn.getAccountInfo(getUserStatsAccountPublicKey(programId, payer));
    if (stats) return payer;
  }
}

async function main() {
  console.log('RPC:', RPC.replace(/api-key=[^&]+/, 'api-key=***'));
  await step('getSlot', () => conn.getSlot());

  const wallet = process.argv[2]
    ? new PublicKey(process.argv[2])
    : await step('find an active Drift wallet from recent transactions', findActiveWallet);
  if (!wallet) return console.log('No wallet found; stopping.');
  console.log('Wallet:', wallet.toBase58());

  const driftClient = new DriftClient({
    connection: conn,
    wallet: new Wallet(Keypair.generate()), // read-only dummy; never signs
    env: 'mainnet-beta',
    accountSubscription: { type: 'polling', accountLoader: new BulkAccountLoader(conn, 'confirmed', 0) },
  });

  // Discovery path A: derived addresses (the planned approach)
  const stats: any = await step('read UserStats (count of Subaccounts)', () =>
    driftClient.program.account.userStats.fetch(getUserStatsAccountPublicKey(programId, wallet)));
  const n = stats?.numberOfSubAccountsCreated ?? 0;
  console.log('  Subaccounts created:', n);
  const pdas = Array.from({ length: n }, (_, i) => getUserAccountPublicKeySync(programId, wallet, i));
  const infos = await step(`getMultipleAccounts for ${n} derived Subaccounts`, () => conn.getMultipleAccountsInfo(pdas));
  const live = pdas.filter((_, i) => infos?.[i]);
  console.log('  Subaccounts still open:', live.length);

  // Discovery path B: getProgramAccounts filtered by authority (fallback approach)
  await step('getProgramAccounts filtered by authority', () =>
    conn.getProgramAccounts(programId, {
      dataSlice: { offset: 0, length: 0 },
      filters: [getUserFilter(), { memcmp: { offset: 8, bytes: wallet.toBase58() } }],
    }).then(r => console.log('  found:', r.length)));

  // Full read: markets, oracles and margin maths
  const subOk = await step('DriftClient.subscribe (all markets and oracles)', () => driftClient.subscribe());
  if (subOk === false) return console.log('Subscribe returned false; stopping.');

  for (const pk of live.slice(0, 3)) {
    const user = new User({ driftClient, userAccountPublicKey: pk,
      accountSubscription: { type: 'polling', accountLoader: new BulkAccountLoader(conn, 'confirmed', 0) } });
    await step(`read Subaccount ${pk.toBase58().slice(0, 8)}…`, async () => {
      await user.subscribe();
      const q = (x: any) => convertToNumber(x, QUOTE_PRECISION).toFixed(2);
      console.log(`  Subaccount ${user.getUserAccount().subAccountId}: equity $${q(user.getTotalCollateral().add(user.getUnrealizedPNL(true)))}` +
        `, free collateral $${q(user.getFreeCollateral())}, leverage ${(user.getLeverage().toNumber() / 10000).toFixed(2)}x` +
        `, open orders ${user.getOpenOrders().length}`);
      for (const p of user.getActivePerpPositions()) {
        console.log(`    perp market ${p.marketIndex}: size ${convertToNumber(p.baseAssetAmount, BASE_PRECISION)}` +
          `, liq price ${convertToNumber(user.liquidationPrice(p.marketIndex), PRICE_PRECISION).toFixed(4)}` +
          `, unrealised $${q(user.getUnrealizedPNL(true, p.marketIndex))}`);
      }
      await user.unsubscribe();
    });
  }
  await driftClient.unsubscribe();
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
