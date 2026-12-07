# 05: Combined view, labels and Trading Accounts

**What to build:** a visitor sees each Wallet on its own, broken down by Venue, and a combined view with totals per Venue and per asset. Wallets can carry labels, and results appear Wallet by Wallet as they load. A fake second Venue with Trading Accounts proves that more than one Venue works and that Trading Account identifiers are shown. See spec 1.1, stories 17–23.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] A single-Wallet view shows that Wallet broken down by Venue
- [ ] A combined view shows total value, totals per Venue and totals per asset
- [ ] Wallets can be given a label shown in both views
- [ ] Results appear per Wallet as each one finishes loading
- [ ] The fake Venue's Trading Accounts are shown with their Venue identifiers (for example "subaccount 2")
- [ ] API-level tests cover combining two Wallets across Holdings and the fake Venue
