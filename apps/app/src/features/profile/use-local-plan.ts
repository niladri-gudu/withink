"use client";

import * as React from "react";

import { ENTITLEMENTS, type ResolvedPlan } from "@withink/core/plans";
import { getPlanSnapshotAction } from "@/features/billing/actions/billing-actions";

import { readLocalProfile, updateLocalPlan } from "./local-profile";

export interface LocalPlan {
  plan: ResolvedPlan;
  backfillDays: number;
  notebookLimit: number;
  maxConcurrentSessions: number;
}

function fromPlan(plan: ResolvedPlan): LocalPlan {
  const entitlements = ENTITLEMENTS[plan];
  return {
    plan,
    backfillDays: entitlements.backfillDays,
    notebookLimit: entitlements.notebookLimit,
    maxConcurrentSessions: entitlements.maxConcurrentSessions,
  };
}

// Module-level cache + single-flight refresh shared by every consumer, so the
// plan is fetched once per page rather than once per card. Components
// subscribing via the hook re-render together when a fresher plan lands.
let cached: LocalPlan | null = null;
let inflight: Promise<LocalPlan | null> | null = null;
let lastFetchedAt = 0;
const REFRESH_INTERVAL_MS = 60_000;
const listeners = new Set<(next: LocalPlan) => void>();

function publish(next: LocalPlan): void {
  cached = next;
  for (const listener of listeners) listener(next);
}

/**
 * Refreshes the plan from the server in the background and persists it to the
 * on-device profile. Returns the fresh snapshot, or null when offline or
 * signed out (callers keep their cached value).
 */
export function refreshLocalPlan(force = false): Promise<LocalPlan | null> {
  if (inflight) return inflight;
  // Navigation mounts several consumers at once; a known plan refreshed in
  // the last minute is fresh enough. Callers can force (e.g. after checkout).
  if (!force && cached && Date.now() - lastFetchedAt < REFRESH_INTERVAL_MS) {
    return Promise.resolve(cached);
  }
  lastFetchedAt = Date.now();

  inflight = getPlanSnapshotAction()
    .then((res) => {
      if (!res.success || !res.data) return null;
      const next: LocalPlan = {
        plan: res.data.plan,
        backfillDays: res.data.backfillDays,
        notebookLimit: res.data.notebookLimit,
        maxConcurrentSessions: res.data.maxConcurrentSessions,
      };
      publish(next);
      void updateLocalPlan(next.plan);
      return next;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });

  return inflight;
}

/**
 * Local-first plan limits. Renders immediately from the last plan seen (or
 * Free on a cold profile) and reconciles in the background.
 */
export function useLocalPlan(): LocalPlan {
  const [plan, setPlan] = React.useState<LocalPlan>(
    () => cached ?? fromPlan("free"),
  );

  React.useEffect(() => {
    let alive = true;

    // Initial state already used the module cache when present; only a cold
    // cache needs a disk read, and it resolves asynchronously.
    if (!cached) {
      void readLocalProfile().then((profile) => {
        if (alive && profile) setPlan(fromPlan(profile.lastKnownPlan));
      });
    }

    const listener = (next: LocalPlan) => {
      if (alive) setPlan(next);
    };
    listeners.add(listener);
    void refreshLocalPlan();

    return () => {
      alive = false;
      listeners.delete(listener);
    };
  }, []);

  return plan;
}
