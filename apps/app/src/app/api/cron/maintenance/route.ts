import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

import { env } from "@/config/env";
import { logger } from "@/server/logger";
import { EntryRepository } from "@/features/journal/repositories/entry-repository";

/**
 * Deletion tombstones are retained long enough for an offline device to
 * observe the delete, then garbage-collected. Purging one too early would let
 * a device that was offline for longer than the window re-create the entry.
 * 30 days is deliberately well beyond any realistic offline period.
 */
const TOMBSTONE_RETENTION_DAYS = 30;

function matches(provided: string | null, secret: string): boolean {
  if (!provided) return false;
  const actual = Buffer.from(provided);
  const expected = Buffer.from(secret);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Vercel Cron entry point for maintenance. Currently garbage-collects expired
 * deletion tombstones. Idempotent and safe to run on a schedule.
 * Auth is `Authorization: Bearer $CRON_SECRET` only (Vercel's convention).
 * Query-string secrets are never accepted: they leak into access logs, proxy
 * logs, and browser history.
 */
export async function GET(request: NextRequest) {
  if (!env.CRON_ENABLED) {
    return NextResponse.json({ error: "Cron is disabled." }, { status: 503 });
  }

  const secret = env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "Cron is not configured." },
      { status: 503 },
    );
  }

  const header = request.headers.get("authorization");
  const provided = header?.startsWith("Bearer ") ? header.slice(7) : null;

  if (!matches(provided, secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const cutoff = new Date(
      Date.now() - TOMBSTONE_RETENTION_DAYS * 24 * 60 * 60 * 1000,
    );
    const purged = await EntryRepository.purgeTombstones(cutoff);
    return NextResponse.json({ purgedTombstones: purged, cutoff });
  } catch (error) {
    logger.error(
      "Tombstone maintenance failed",
      error instanceof Error ? error : undefined,
    );
    return NextResponse.json(
      { error: "Tombstone maintenance failed." },
      { status: 500 },
    );
  }
}
