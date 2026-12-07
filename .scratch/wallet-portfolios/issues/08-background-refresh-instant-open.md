# 08: Background refresh and instant open

**What to build:** saved Portfolios refresh in the background every 5 minutes and store a latest Snapshot, so opening a Portfolio is instant and shows the Snapshot's age. A Portfolio nobody has opened for 30 days stops refreshing, and starts again when its link is next opened. See spec 1.1, stories 40–41 and 45.

**Blocked by:** 06, 07

**Status:** ready-for-agent

- [ ] Each saved Portfolio gets a fresh Snapshot every 5 minutes
- [ ] Opening a Portfolio shows its latest Snapshot immediately, with its age and Venue Status
- [ ] Refresh pauses for Portfolios not opened in 30 days, and resumes on the next open
- [ ] API-level tests drive the schedule, pause and resume with the fake clock
