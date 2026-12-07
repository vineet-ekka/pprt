# 09: Value history

**What to build:** a Portfolio shows a chart of its total value over time, broken down per Wallet and per Venue. 5-minute Snapshots are kept for 7 days, reduced to hourly after that, and deleted after 1 year. Full detail stays only in the latest Snapshot. See spec 1.1, stories 42–44.

**Blocked by:** 08

**Status:** done

- [x] The Portfolio page charts total value over time
- [x] The chart can be broken down per Wallet and per Venue
- [x] Snapshots older than 7 days are reduced to hourly
- [x] Snapshots older than 1 year are deleted
- [x] API-level tests check reduction and expiry by moving the fake clock

**Note:** a Portfolio's latest Snapshot is kept even past 1 year, so a long-unopened Portfolio still opens instantly (story 40).
