// Venue Status rules (spec 1.1, "Venue Status rules").
import type { VenueStatus } from "./venue.js";

/** Data this old or older is stale. */
export const FRESH_MS = 60_000;
/** An RPC further than this many slots behind the chain tip is lagging. */
export const MAX_SLOT_LAG = 150;

/**
 * The status of a Venue read that succeeded (a failed read is red).
 * `tipSlot` is null when the chain tip couldn't be read: lag is then unknown, so the data can't be called green.
 */
export function venueStatus({ fetchedAt, now, slot, tipSlot }: { fetchedAt: number; now: number; slot: number; tipSlot: number | null }): VenueStatus {
  const fresh = now - fetchedAt < FRESH_MS;
  const nearTip = tipSlot !== null && tipSlot - slot <= MAX_SLOT_LAG;
  return fresh && nearTip ? "green" : "yellow";
}

/** A stored Venue Status as of `now`: green data turns yellow once it is no longer fresh. */
export function agedStatus({ status, fetchedAt, now }: { status: VenueStatus; fetchedAt: number; now: number }): VenueStatus {
  return status === "green" && now - fetchedAt >= FRESH_MS ? "yellow" : status;
}
