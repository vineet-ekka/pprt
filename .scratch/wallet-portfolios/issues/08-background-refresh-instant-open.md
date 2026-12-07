# 08: Background refresh and instant open

**What to build:** saved Portfolios refresh in the background every 5 minutes and store a latest Snapshot, so opening a Portfolio is instant and shows the Snapshot's age. A Portfolio nobody has opened for 30 days stops refreshing, and starts again when its link is next opened. See spec 1.1, stories 40–41 and 45.

**Blocked by:** 06, 07

**Status:** ready-for-agent

- [ ] Each saved Portfolio gets a fresh Snapshot every 5 minutes
- [ ] Opening a Portfolio shows its latest Snapshot immediately, with its age and Venue Status
- [ ] Refresh pauses for Portfolios not opened in 30 days, and resumes on the next open
- [ ] API-level tests drive the schedule, pause and resume with the fake clock

## Comments

- From the ticket 05 review: in `/api/view/stream`, a token first seen in a Wallet that finishes later is priced by a separate Jupiter lookup (`createPricer` in `src/app.ts`). Totals within one refresh can then mix prices taken at different moments. The spec says prices for one refresh are taken together, so a Snapshot must price every asset in one lookup; `/api/view` already does.

**Leftover from ticket 06 review** (touch while in this code):
- The 60-second freshness limit is defined twice: `FRESH_MS` in `src/status.ts` and in `public/index.html`. Serve it to the page (e.g. in the API response) so the rule lives in one place.
- The page's 30-second auto-refresh and its client-side ageing to yellow have no behaviour test, only source-text checks in `test/api.test.ts`.
