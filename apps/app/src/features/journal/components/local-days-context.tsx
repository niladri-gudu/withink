"use client";

import * as React from "react";

/**
 * What the encrypted-entry gate already knows about the local timeline:
 * the plan's lower bound and which dates have a page. The editor shell reads
 * this instead of mounting its own timeline query, so opening a page never
 * starts a second background sync.
 */
export interface KnownLocalDays {
  /** Oldest date a NEW page may target; null when unlimited (Pro). */
  windowStart: string | null;
  /** Dates that exist in the local timeline. */
  dates: ReadonlySet<string>;
  /** False when the key is missing, so existence cannot be known yet. */
  known: boolean;
}

const KnownLocalDaysContext = React.createContext<KnownLocalDays | null>(null);

export function LocalDaysProvider({
  value,
  children,
}: {
  value: KnownLocalDays;
  children: React.ReactNode;
}) {
  return (
    <KnownLocalDaysContext.Provider value={value}>
      {children}
    </KnownLocalDaysContext.Provider>
  );
}

/** Null outside encrypted accounts (the legacy server path owns the rules). */
export function useKnownLocalDays(): KnownLocalDays | null {
  return React.useContext(KnownLocalDaysContext);
}
