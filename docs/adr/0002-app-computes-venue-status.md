# ADR-0002: The app works out Venue Status, not each Venue

**Status:** Accepted
**Date:** 2026-12-07

Venues report only the slot they read at; the app works out the Venue Status from that slot, the fetch time and the chain tip (read once per refresh), and a read that throws is red. We first had each Venue report its own status, but a Venue holding one status shared across Wallets gave wrong colours when several Wallets loaded at once (one Wallet's failure turned another's result red), and the rules need the clock and the chain tip, which no Venue should own. Computing it in one place (`src/status.ts`) means every Venue, including the perpetuals Venues in spec 1.2, follows the same rules with nothing to implement. If a Venue ever needs its own warning (say, an exchange's oracle is stale), add a field to its read result rather than bringing back a per-Venue status.
