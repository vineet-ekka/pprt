Status: ready-for-agent

# Spec 1.1: Wallet Portfolios

## Problem Statement

People who hold or track several Solana Wallets have to check each one separately, on each Venue's own website, to see what it holds. Most portfolio tools want a Wallet connected before they show or save anything, so tracking Wallets you don't control (a fund's treasury, a trader you follow) or keeping a set of Wallets together is clumsy. Even when the data loads, it's hard to tell how fresh it is, or whether a Venue failed to load.

## Solution

A website where anyone can paste one or more Solana Wallet addresses and immediately see what each Wallet holds, Venue by Venue, without connecting a Wallet or signing in. Wallets can be saved together as a named Portfolio, reached through a private Portfolio Link. Saved Portfolios are refreshed in the background, so they open instantly and build up a value history. Every figure shows how fresh it is, and each Venue shows a green, yellow or red Venue Status.

The first Venue is Holdings: a Wallet's SOL, tokens and native stake. Perpetuals Venues (spec 1.2) plug into the same Venue interface later.

## User Stories

### Entering and checking Wallets
1. As a visitor, I want to paste a single Wallet address and see results, so that I can check one Wallet quickly.
2. As a visitor, I want to paste many Wallet addresses at once, separated by commas, spaces or new lines, so that I don't have to enter them one by one.
3. As a visitor, I want duplicate addresses removed automatically, so that a Wallet isn't counted twice.
4. As a visitor, I want an invalid address flagged clearly with the reason, so that I can fix typos.
5. As a visitor, I want the valid addresses to load even when some are invalid, so that one typo doesn't block everything.
6. As a visitor, I want a warning when a Wallet looks empty or has never been used, so that I can spot a wrong address, while still being able to keep it.
7. As a visitor, I want a token account address I paste to be replaced by the Wallet that owns it, with a note, so that I see the Wallet I meant.
8. As a visitor, I want an address that is not a Wallet and has no findable owner to be rejected with an explanation, so that I understand why.
9. As a visitor, I want to be told when I go over 20 Wallets, so that I know the limit.

### Holdings
10. As a visitor, I want to see each Wallet's SOL balance and its USD value, so that I know its main holding.
11. As a visitor, I want to see each token a Wallet holds, with its amount and USD value, so that I see the full picture.
12. As a visitor, I want tokens of both token standards (classic and Token-2022) included, so that nothing is missing.
13. As a visitor, I want a Wallet's native stake shown with its USD value, so that staked SOL counts towards the total.
14. As a visitor, I want tokens worth under $1 hidden by default, so that spam and dust don't clutter the view.
15. As a visitor, I want an option to show the hidden small tokens, so that I can check them if I need to.
16. As a visitor, I want tokens with no known price listed separately and left out of totals, so that totals are never made up.

### Trading Accounts
17. As a visitor, I want each Venue to find the Trading Accounts that belong to a Wallet automatically, so that I don't need to know their addresses.
18. As a visitor, I want each Trading Account shown with the identifier its Venue uses, so that I can match it to the Venue's own site.

### Views
19. As a visitor, I want a view of one Wallet on its own, broken down by Venue, so that I can inspect it in detail.
20. As a visitor, I want a combined view of all Wallets, so that I see total value in one place.
21. As a visitor, I want the combined view to show totals per Venue and per asset, so that I see where value sits.
22. As a visitor, I want to give each Wallet a label, so that I recognise it (for example "Treasury" or "Trading").
23. As a visitor, I want results to appear Wallet by Wallet as they load, so that one slow Wallet doesn't hold up the rest.

### Freshness and Venue Status
24. As a visitor, I want every Venue's data to show "updated X ago", so that I know how fresh it is.
25. As a visitor, I want a green, yellow or red Venue Status for each Venue, so that I can tell at a glance whether the data is trustworthy.
26. As a visitor, I want a Venue that failed to load marked red while the other Venues still show, so that one failure doesn't hide everything.
27. As a visitor, I want a Venue marked yellow when its data is stale or the RPC is behind the chain, so that I'm warned about old data.
28. As a visitor, I want a refresh button, so that I can get the latest data on demand.
29. As a visitor, I want the open page to refresh itself every 30 seconds, so that it stays current without my doing anything.

### Saving and Portfolios
30. As a visitor, I want to save the Wallets I'm viewing as a named Portfolio, so that I can come back to them.
31. As a visitor, I want saving to give me a Portfolio Link, so that I can reopen the Portfolio without signing in or connecting a Wallet.
32. As a visitor, I want a clear warning when saving that losing the link means losing the Portfolio, so that I keep it safe.
33. As a Portfolio Link holder, I want to add and remove Wallets, so that the Portfolio stays up to date.
34. As a Portfolio Link holder, I want to rename the Portfolio and change Wallet labels, so that it stays organised.
35. As a Portfolio Link holder, I want to put the same Wallet in several Portfolios with different labels, so that I can organise them in different ways.
36. As a Portfolio Link holder, I want to make a new link that stops the old one working, so that I can recover from a leaked link.
37. As a Portfolio Link holder, I want to delete a Portfolio, so that it no longer exists anywhere.
38. As a returning visitor, I want a "My Portfolios" list in my browser showing Portfolios I've created or opened, so that I can find them again without saving links myself.
39. As a visitor, I want to track any Wallet, including ones I don't own, so that I can watch funds, treasuries or traders.

### Monitoring and history
40. As a Portfolio Link holder, I want a saved Portfolio to open instantly with its latest Snapshot, so that I don't wait for every Venue to load.
41. As a Portfolio Link holder, I want saved Portfolios refreshed in the background every 5 minutes, so that their data stays current while I'm away.
42. As a Portfolio Link holder, I want a chart of the Portfolio's total value over time, so that I can see how it's changing.
43. As a Portfolio Link holder, I want the history broken down per Wallet and per Venue, so that I can see what drove the changes.
44. As a Portfolio Link holder, I want about a year of history (5-minute detail for the last 7 days, hourly before that), so that I can see both recent moves and the longer trend.
45. As a Portfolio Link holder, I want background refreshing of a Portfolio nobody has opened for 30 days to pause, and to resume when its link is next opened, so that the service stays affordable while my Portfolio is kept.

## Implementation Decisions

- **Stack:** TypeScript on Node 22 (ADR-0001). A single Node server runs the HTTP API, serves the web page and runs the background refresh.
- **Storage:** SQLite, a single file with no database server. It holds Portfolios, Portfolio Wallets, Portfolio Link secrets and Snapshots.
- **Venue interface:** every Venue implements the same small interface:
  - discover the Trading Accounts for a Wallet;
  - read their contents into the shared result format;
  - report the slot it read at; the app works out the Venue Status from that slot, the fetch time and the chain tip, so every Venue follows the same rules.
  
  Holdings is the first Venue. A fake Venue exists for tests. Perpetuals Venues are added in spec 1.2 without changing anything else.
- **Shared result format:** for each Wallet and Venue, the result carries its Trading Accounts, the assets in them (amount, USD value or "unpriced"), the Venue Status, the slot read and the fetch time. The combined view is built only from this format.
- **Holdings:**
  - SOL comes from the Wallet's balance.
  - Tokens come from both token programs.
  - Native stake comes from stake accounts whose withdraw authority is the Wallet.
  - NFTs are skipped.
- **Prices:** the Jupiter token lookup (names, symbols and USD prices in one call), with prices for one refresh taken together so totals are consistent. A token with no price is "unpriced": listed, never added to totals. Tokens under $1 are hidden by default (a display setting, not a data filter).
- **Address checks,** in order:
  1. Base58 format and 32-byte length.
  2. If the address is an account owned by the token program, replace it with its owning Wallet and add a note.
  3. If the address is any other non-Wallet account, reject it.
  4. If the Wallet has no balance and no history, warn but keep it.
  
  At most 20 Wallets per request or Portfolio.
- **Venue Status rules:**
  - Green: fetched under 60 seconds ago and the RPC is within about 150 slots of the chain tip.
  - Yellow: older than that, or RPC lag (including when the chain tip can't be read).
  - Red: the last fetch failed.
- **Portfolio Link:** a long random secret in the link. It's stored hashed, so a leaked database doesn't reveal working links. Making a new link replaces the stored hash. There is no sign-in, and Wallet ownership is never checked.
- **"My Portfolios":** kept only in the browser's local storage.
- **API shape (behaviour, not exact routes):**
  - look up Wallets without saving;
  - create a Portfolio (returns the link);
  - read a Portfolio's latest Snapshot;
  - refresh it now;
  - change its name, Wallets and labels;
  - make a new link;
  - delete it;
  - read its history.
  
  Every Portfolio call is authorised only by the link secret.
- **Background refresh:** every 5 minutes for each Portfolio opened within the last 30 days. Each run writes a Snapshot:
  - totals per Wallet and per Venue in every Snapshot;
  - full detail kept only in the latest Snapshot.
  
  5-minute Snapshots are reduced to hourly after 7 days and deleted after 1 year.
- **External dependencies behind interfaces:** Solana RPC, the Jupiter token lookup and the clock, so tests can replace all three.
- **RPC:** configured through `RPC_URL`; a public RPC by default. Node needs `NODE_USE_ENV_PROXY=1` inside the cloud sandbox (environment note, not product behaviour).

## Testing Decisions

- **Good tests check behaviour visible from outside:** what the API returns and what the page shows, not internal functions or how data is stored.
- **Seam 1: the HTTP API (main seam).** Tests drive the API as the web page does, with fakes for the Solana RPC, the Jupiter token lookup and the clock. This covers:
  - address checks;
  - discovery through the fake Venue and Holdings;
  - single-Wallet and combined views;
  - unpriced and small-token handling;
  - Venue Status colours, including lag and failure;
  - partial results;
  - saving, editing, new link, deletion and access with an old link;
  - the background refresh schedule, the 30-day pause and resume;
  - Snapshot reduction and expiry, by moving the fake clock.
- **Seam 2: the Venue interface.** Each Venue is tested on its own against recorded real mainnet RPC responses stored as fixtures, so on-chain data is decoded correctly without live calls. Holdings fixtures cover: a Wallet with SOL only, one with classic and Token-2022 tokens, one with native stake, and an empty Wallet.
- **Optional live check:** one smoke test, run on demand only, hits real mainnet with a known active Wallet.
- **Prior art:** none in the repository yet; these tests set the pattern. The halted Drift prototype on the `prototype/rpc-discovery` branch shows the RPC call style and the proxy setting.

## Out of Scope

- Perpetuals Venues and every 1.2 data field (that's spec 1.2; the exchange is still to be chosen after the Drift finding).
- NFTs.
- Sign-in of any kind, Wallet connection, and proof of Wallet ownership.
- Sharing a Portfolio read-only.
- Alerts and notifications.
- Recovering a lost Portfolio Link.
- `.sol` name lookup.
- Historical P&L, cost basis and tax exports.
- Running in production (hosting, scaling, a paid RPC).

## Further Notes

- Drift's original program has been inactive since its April 2026 exploit (see the `prototype/rpc-discovery` branch), which is why 1.1 starts with Holdings rather than a perpetuals Venue.
- The RPC limits of the public endpoint for stake-account lookups (`getProgramAccounts` filtered by withdraw authority) are untested. If they fail, a paid RPC becomes a requirement and is requested through the environment's secure credentials form.
- The project folder keeps the name `drift-portfolio-prototype` by choice.
