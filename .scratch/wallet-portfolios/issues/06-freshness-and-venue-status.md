# 06: Freshness and Venue Status

**What to build:** every Venue's data shows how fresh it is and a green, yellow or red Venue Status. A failing Venue never hides the others. The page refreshes on demand and every 30 seconds. See spec 1.1, stories 24–29.

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] Each Venue shows "updated X ago"
- [ ] Green: fetched under 60 seconds ago and the RPC within about 150 slots of the chain tip
- [ ] Yellow: older than that, or RPC lag
- [ ] Red: the last fetch failed, while other Venues still show their data
- [ ] A refresh button reloads the data
- [ ] The open page refreshes automatically every 30 seconds
- [ ] API-level tests cover each colour, using the fake clock and a failing fake Venue
