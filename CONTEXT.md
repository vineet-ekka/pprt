# Drift Portfolio

A read-only view of Drift perpetuals activity across one or more Solana wallets, without connecting a wallet.

## Ownership

**Wallet**:
A Solana address that owns Subaccounts; the address a user enters. Called the "authority" by Drift.
_Avoid_: account, authority, address (on its own)

**Subaccount**:
One numbered Drift trading account owned by a Wallet.
_Avoid_: account, user account, trading account

**Portfolio**:
The set of Wallets viewed together.
_Avoid_: group, bundle

**Delegate**:
A Wallet permitted to trade another Wallet's Subaccount without owning it. Delegated Subaccounts are not part of the delegate's Portfolio.

## Money

**Collateral**:
The deposits and borrows held in a Subaccount, each valued in USD.
_Avoid_: balance, margin

**Equity**:
The total USD value of a Subaccount: Collateral plus unrealised P&L.
_Avoid_: account value, net worth

**Settled P&L**:
Profit or loss that Drift has already moved into Collateral. Not the same as full realised P&L.
_Avoid_: realised P&L

**Oracle Price**:
The price Drift uses for margin and liquidation; the only source of USD values. USDC is valued at exactly $1.
_Avoid_: market price, spot price

## Positions

**Position**:
A Subaccount's open exposure in one perpetual market, long or short.

**Net Position**:
The sum of all Positions in one market across a Portfolio, with longs positive and shorts negative.
_Avoid_: combined position, aggregate

**Open Order**:
An unfilled Drift order in a Subaccount: limit, market or trigger (stop-loss or take-profit).

## Freshness

**Venue Status**:
Whether Drift data is current: green (fresh and the RPC is near the chain tip), yellow (stale or the RPC is lagging), or red (the last fetch failed).
_Avoid_: health, connection state
