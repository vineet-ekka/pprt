# Solana Portfolio

A read-only view of what one or more Solana wallets hold across Venues, without connecting a wallet.

## Ownership

**Wallet**:
A Solana address that owns Holdings and Trading Accounts; the address a user enters. Some Venues call it the "authority".
_Avoid_: account, authority, address (on its own)

**Portfolio**:
A named set of Wallets viewed together. Anyone holding its Portfolio Link can see and change it.
_Avoid_: group, bundle

**Portfolio Wallet**:
A Wallet's place in a Portfolio, carrying its label there. The same Wallet can appear in several Portfolios with different labels.
_Avoid_: member, entry

**Portfolio Link**:
The secret link that gives access to one Portfolio. There is no sign-in and no Wallet connection; whoever holds the link has access.
_Avoid_: share link, login, account

**Watched Wallet**:
Any Wallet in a Portfolio. Ownership is never checked, so a Portfolio may hold Wallets that belong to someone else.
_Avoid_: my wallet, connected wallet

## Venues

**Venue**:
Any source the app reads a Wallet's positions from: an exchange, a lending protocol, or the Wallet itself.
_Avoid_: exchange, protocol, platform (as general terms)

**Holdings**:
The Venue made up of what a Wallet holds directly: SOL, tokens and native stake.
_Avoid_: balances, spot, wallet venue

**Trading Account**:
An account a Venue keeps for a Wallet, identified however that Venue identifies it (for example "subaccount 2").
_Avoid_: subaccount, account (on its own), user account

**Stake account**:
A native stake account whose withdraw authority is the Wallet. Holdings shows each one as its own Trading Account, valued at its whole balance.
_Avoid_: staking position, delegation

**Venue Status**:
Whether a Venue's data is current: green (fresh and the RPC is near the chain tip), yellow (stale or the RPC is lagging), or red (the last fetch failed).
_Avoid_: health, connection state

## Money

**Collateral**:
The deposits and borrows held in a Trading Account, each valued in USD.
_Avoid_: balance, margin

**Equity**:
The total USD value of a Trading Account: Collateral plus unrealised P&L.
_Avoid_: account value, net worth

**Settled P&L**:
Profit or loss a Venue has already moved into Collateral. Not the same as full realised P&L.
_Avoid_: realised P&L

**Oracle Price**:
The price a perpetuals Venue uses for margin and liquidation; the USD source for that Venue's values.
_Avoid_: market price, spot price

## Positions

**Position**:
A Trading Account's open exposure in one perpetual market, long or short.

**Net Position**:
The sum of all Positions in one market across a Portfolio, with longs positive and shorts negative.
_Avoid_: combined position, aggregate

**Open Order**:
An unfilled order in a Trading Account: limit, market or trigger (stop-loss or take-profit).

## Monitoring

**View**:
What a set of Wallets holds right now, per Wallet and Venue, priced together, with a combined total. A Snapshot is a saved View.
_Avoid_: report, dashboard

**Snapshot**:
A record of a Portfolio's values at one moment, kept so the Portfolio can be shown instantly and its history charted.
_Avoid_: cache, backup
