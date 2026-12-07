# 05: Combined view, labels and Trading Accounts

**What to build:** a visitor sees each Wallet on its own, broken down by Venue, and a combined view with totals per Venue and per asset. Wallets can carry labels, and results appear Wallet by Wallet as they load. A fake second Venue with Trading Accounts proves that more than one Venue works and that Trading Account identifiers are shown. See spec 1.1, stories 17–23.

**Blocked by:** 01

**Status:** done

- [x] A single-Wallet view shows that Wallet broken down by Venue
- [x] A combined view shows total value, totals per Venue and totals per asset
- [x] Wallets can be given a label shown in both views
- [x] Results appear per Wallet as each one finishes loading
- [x] The fake Venue's Trading Accounts are shown with their Venue identifiers (for example "subaccount 2")
- [x] API-level tests cover combining two Wallets across Holdings and the fake Venue
