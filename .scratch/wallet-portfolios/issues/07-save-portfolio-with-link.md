# 07: Save a Portfolio with a Portfolio Link

**What to build:** a visitor saves the Wallets they're viewing as a named Portfolio and gets a Portfolio Link, with no sign-in and no Wallet connection. Anyone holding the link can reopen and change the Portfolio, make a new link, or delete it. The browser keeps a "My Portfolios" list. Data is stored in SQLite, and link secrets are stored hashed. See spec 1.1, stories 30–39.

**Blocked by:** 02, 05

**Status:** ready-for-agent

- [ ] Saving with a name returns a Portfolio Link and shows a clear warning that a lost link means a lost Portfolio
- [ ] Opening the link shows the Portfolio
- [ ] The Portfolio can be renamed, Wallets added or removed (with the address checks from 02), and labels changed
- [ ] The same Wallet can be in several Portfolios with different labels
- [ ] "Make a new link" stops the old link working
- [ ] Deleting the Portfolio removes it, and its link no longer works
- [ ] Link secrets are stored only as hashes
- [ ] The browser shows a "My Portfolios" list of Portfolios created or opened there
- [ ] API-level tests cover saving, editing, the new link, old-link refusal and deletion

## Comments

- From the ticket 05 review: labels are matched to the final Wallet address. If the user types a token account that is replaced by its owning Wallet, the label is dropped (`parseRequest` in `src/app.ts`). Portfolio Wallets store labels, so carry the label over when an address is swapped.
