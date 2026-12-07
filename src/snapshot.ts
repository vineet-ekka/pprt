// Snapshots: a saved View of a Portfolio, built at one refresh and shown later with its Venue Statuses aged.
// Stored as JSON. These shapes are what old rows are read back as: changing them needs a migration or a version check.
import type { View } from "./view.js";
import { agedStatus } from "./status.js";

/** The summary kept for every Snapshot, for the value history chart. */
export interface SnapshotTotals {
  totalUsd: number | null;
  wallets: { wallet: string; totalUsd: number | null; venues: { venue: string; totalUsd: number | null }[] }[];
}

export interface Snapshot {
  takenAt: number;
  totals: SnapshotTotals;
  /** The full View; only a Portfolio's latest Snapshot keeps it, older ones have null. */
  detail: View | null;
}

/** One point on the value history chart. */
export type HistoryPoint = { takenAt: number } & SnapshotTotals;

export function snapshotOf(view: View, takenAt: number): Snapshot {
  return {
    takenAt,
    totals: {
      totalUsd: view.combined.totalUsd,
      wallets: view.wallets.map((w) => ({ wallet: w.wallet, totalUsd: w.totalUsd, venues: w.venues.map((v) => ({ venue: v.venue, totalUsd: v.totalUsd })) })),
    },
    detail: view,
  };
}

/** The Snapshot's View as of `now`, each Venue Status aged to match; null when there is no full View to show. */
export function asOf(snapshot: Snapshot | undefined, now: number): (View & { takenAt: number }) | null {
  if (!snapshot?.detail) return null;
  const { wallets, combined } = snapshot.detail;
  return {
    takenAt: snapshot.takenAt,
    combined,
    wallets: wallets.map((w) => ({
      ...w,
      venues: w.venues.map((v) => ({ ...v, status: agedStatus({ status: v.status, fetchedAt: v.fetchedAt, now }) })),
    })),
  };
}
