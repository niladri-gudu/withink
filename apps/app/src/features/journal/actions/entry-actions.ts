"use server";

import { z } from "zod";

import { isEncryptedOrEmpty } from "@/lib/ciphertext";
import { getRequestSession } from "@/lib/request-cache";
import { addDays } from "@/lib/utils/date";
import { clampViewerToday } from "@/lib/viewer-today";
import { handleError, ValidationError, type AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { EntitlementsService } from "@/features/billing/services/entitlements-service";
import { EncryptionSettingsRepository } from "@/features/encryption/repositories/encryption-settings-repository";

import { EntryConflictError } from "../repositories/entry-conflict";
import { resolveFilingTarget } from "../services/entry-sync-service";
import {
  JournalService,
  type DecryptedEntry,
} from "../services/journal-service";
import { dateStringSchema, saveEntrySchema } from "../validation/entry-schema";

/** Cap on dates per bulk pull: bounds the Mongo `$in` set and payload size. */
const BULK_FETCH_LIMIT = 50;

const bulkDatesSchema = z.array(dateStringSchema).min(1).max(BULK_FETCH_LIMIT);

export async function getEntryAction(
  date: string,
  today: string,
): Promise<{ success: boolean; data?: DecryptedEntry | null; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const entry = await JournalService.getEntryForDate(
      session.user.id,
      date,
      clampViewerToday(today),
    );
    return { success: true, data: entry };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export interface SaveEntryConflict {
  code: "conflict" | "deleted";
  serverRev: number | null;
}

/**
 * Why a save was rejected for a reason other than an edit conflict.
 *
 * `retryable: false` is a terminal answer for this exact payload: retrying it
 * unchanged will always fail (validation, plan window, future date, a lost
 * session). The queue keeps the encrypted local copy but stops pretending it
 * is still syncing. `retryable: true` covers temporary conditions (locked
 * session, infrastructure, network) and is retried with backoff.
 */
export type SaveEntryFailureCode =
  "invalid" | "locked" | "unauthorized" | "transient";

export interface SaveEntryFailure {
  code: SaveEntryFailureCode;
  retryable: boolean;
}

function classifyFailure(error: AppError): SaveEntryFailure {
  switch (error.type) {
    case "VALIDATION":
    case "BUSINESS_RULE":
      return { code: "invalid", retryable: false };
    case "AUTHENTICATION":
    case "AUTHORIZATION":
      return { code: "unauthorized", retryable: false };
    default:
      return { code: "transient", retryable: true };
  }
}

export async function saveEntryAction(
  inputData: unknown,
  userLocalToday: string,
): Promise<{
  success: boolean;
  data?: DecryptedEntry;
  error?: string;
  /** Present when the write was rejected by optimistic concurrency. */
  conflict?: SaveEntryConflict;
  /** Present when the write failed for a non-conflict reason. */
  failure?: SaveEntryFailure;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return {
        success: false,
        error: "Unauthorized",
        failure: { code: "unauthorized", retryable: false },
      };
    }

    // 1. Validate fields using Zod
    const validated = saveEntrySchema.parse(inputData);

    // 2-4. Encryption settings, plan entitlements and the filing target are
    // independent reads. Resolve them in parallel instead of stacking three
    // sequential round-trips on every autosave.
    const [encryptionSettings, entitlements, filingTarget] = await Promise.all([
      EncryptionSettingsRepository.getSettings(session.user.id),
      // Plan's backfill window (Free 14d · Plus 90d · Pro ∞).
      EntitlementsService.getEntitlements(session.user.id),
      // Never trust a client notebook id: owned ids pass through, unknown or
      // foreign ids coerce to the default notebook so an offline save can
      // never fail (or land cross-tenant).
      validated.notebookId
        ? resolveFilingTarget(session.user.id, validated.notebookId)
        : Promise.resolve(undefined),
    ]);

    // Zero-knowledge accounts may only persist ciphertext. The client is
    // untrusted: a stale pre-migration tab or a crafted action call must
    // never be able to embed plaintext into an encrypted journal.
    if (encryptionSettings?.isClientEncrypted) {
      const contentFields = [
        ["title", validated.title],
        ["contentHtml", validated.contentHtml],
        ["contentText", validated.contentText],
        ["contentJson", validated.contentJson],
      ] as const;
      for (const [field, value] of contentFields) {
        if (!isEncryptedOrEmpty(value)) {
          throw new ValidationError(
            `Encrypted journals can only save encrypted ${field}.`,
          );
        }
      }
    }

    // 4. Delegate to JournalService
    const entry = await JournalService.saveJournalEntry(
      session.user.id,
      validated.date,
      {
        title: validated.title,
        mood: validated.mood,
        contentHtml: validated.contentHtml,
        contentText: validated.contentText,
        contentJson: validated.contentJson,
        wordCount: validated.wordCount,
      },
      clampViewerToday(userLocalToday),
      {
        backfillDays: entitlements.backfillDays,
        notebookId: filingTarget,
        baseRev: validated.baseRev,
        restore: validated.restore === true,
      },
    );

    return { success: true, data: entry };
  } catch (err) {
    if (err instanceof EntryConflictError) {
      return {
        success: false,
        error: err.safeMessage,
        conflict: { code: err.code, serverRev: err.serverRev },
      };
    }
    if (err instanceof z.ZodError) {
      return {
        success: false,
        error: "Invalid entry payload.",
        failure: { code: "invalid", retryable: false },
      };
    }
    const appError = handleError(err);
    return {
      success: false,
      error: appError.safeMessage,
      failure: classifyFailure(appError),
    };
  }
}

/**
 * Bulk entry fetch for the zero-knowledge sync engine. Replaces the previous
 * one-server-action-per-date pull with one query for up to 50 dates. The
 * caller chunks larger dirty sets; `$in` is bounded by the schema above.
 */
export async function getEntriesBulkAction(
  dates: string[],
): Promise<{ success: boolean; data?: DecryptedEntry[]; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const parsed = bulkDatesSchema.parse(dates);
    const entries = await JournalService.getEntriesByIds(
      session.user.id,
      parsed,
    );
    return { success: true, data: entries };
  } catch (err) {
    if (err instanceof z.ZodError) {
      return { success: false, error: "Invalid request" };
    }
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

// Pagination and filter arguments come from the client (Server Action args
// are attacker-controlled) — clamp them before they reach Mongo so a crafted
// call can't dump the whole collection or inject query operators.
const entriesListArgsSchema = z.object({
  page: z.number().int().min(1).max(10_000),
  limit: z.number().int().min(1).max(50),
  filters: z
    .object({
      search: z.string().trim().max(200).optional(),
      mood: z.number().int().min(1).max(5).nullable().optional(),
      timeFilter: z.enum(["all", "week", "month"]).optional(),
      today: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      notebookId: z
        .string()
        .regex(/^[a-f\d]{24}$/i)
        .optional(),
    })
    .optional(),
});

export async function getEntriesListAction(
  page: number,
  limit: number,
  filters?: {
    search?: string;
    mood?: number | null;
    timeFilter?: "all" | "week" | "month";
    today?: string;
    notebookId?: string;
  },
): Promise<{
  success: boolean;
  data?: { entries: DecryptedEntry[]; total: number };
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const parsed = entriesListArgsSchema.parse({ page, limit, filters });
    const safeFilters = parsed.filters
      ? {
          ...parsed.filters,
          today: parsed.filters.today
            ? clampViewerToday(parsed.filters.today)
            : undefined,
        }
      : undefined;

    // Search is an escaped-but-unindexed $regex scan plus a parallel count —
    // throttle per user so a scripted client can't pin shared Mongo CPU.
    const limit_ = await rateLimit(`entries-list:${session.user.id}`, {
      limit: 30,
      windowSeconds: 60,
    });
    if (!limit_.success) {
      return { success: false, error: "Too many requests. Try again soon." };
    }

    const result = await JournalService.getEntriesPage(
      session.user.id,
      parsed.page,
      parsed.limit,
      safeFilters,
    );
    return { success: true, data: result };
  } catch (err) {
    if (err instanceof z.ZodError) {
      return { success: false, error: "Invalid request" };
    }
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export async function getStreakAndStatsAction(localToday: string): Promise<{
  success: boolean;
  data?: {
    currentStreak: number;
    totalEntries: number;
    totalWords: number;
    averageWords: number;
  };
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const [dates, stats] = await Promise.all([
      JournalService.getEntryDates(session.user.id),
      JournalService.getEntryStats(session.user.id),
    ]);

    if (dates.length === 0) {
      return {
        success: true,
        data: {
          currentStreak: 0,
          totalEntries: 0,
          totalWords: stats.totalWords,
          averageWords: stats.averageWords,
        },
      };
    }

    const today = clampViewerToday(localToday);
    const yesterday = addDays(today, -1);
    const lastEntryDate = dates[0];

    let currentStreak = 0;
    const totalEntries = dates.length;

    if (lastEntryDate === today || lastEntryDate === yesterday) {
      let expectedDate = lastEntryDate;
      for (const entryDate of dates) {
        if (entryDate === expectedDate) {
          currentStreak++;
          expectedDate = addDays(expectedDate, -1);
        } else if (entryDate < expectedDate) {
          break;
        }
      }
    }

    return {
      success: true,
      data: {
        currentStreak,
        totalEntries,
        totalWords: stats.totalWords,
        averageWords: stats.averageWords,
      },
    };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export interface CalendarEntry {
  date: string;
  mood: number | null;
  wordCount: number;
}

export async function getCalendarEntriesAction(): Promise<{
  success: boolean;
  data?: CalendarEntry[];
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const entries = await JournalService.getCalendarEntries(session.user.id);
    return { success: true, data: entries };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export async function deleteEntryAction(
  date: string,
): Promise<{ success: boolean; data?: boolean; error?: string }> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const deleted = await JournalService.deleteEntry(session.user.id, date);
    return { success: true, data: deleted };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export async function getAllEntriesAction(): Promise<{
  success: boolean;
  data?: DecryptedEntry[];
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const entries = await JournalService.getAllEntriesForExport(
      session.user.id,
    );
    return { success: true, data: entries };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

/**
 * Lightweight variant of `getAllEntriesAction` for the media lightbox: returns
 * every entry WITHOUT the bulky `contentJson` blob, since the lightbox only
 * scans `contentHtml` for image URLs.
 */
export async function getMediaEntriesAction(): Promise<{
  success: boolean;
  data?: DecryptedEntry[];
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const entries = await JournalService.getAllEntriesForMedia(session.user.id);
    return { success: true, data: entries };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}

export async function getEntrySyncListAction(): Promise<{
  success: boolean;
  data?: {
    date: string;
    updatedAt: string;
    rev?: number;
    deleted?: boolean;
  }[];
  error?: string;
}> {
  try {
    const session = await getRequestSession();
    if (!session) {
      return { success: false, error: "Unauthorized" };
    }

    const list = await JournalService.getEntrySyncList(session.user.id);
    const data = list.map((item) => ({
      date: item.date,
      updatedAt:
        item.updatedAt instanceof Date
          ? item.updatedAt.toISOString()
          : new Date(item.updatedAt).toISOString(),
      rev: typeof item.rev === "number" ? item.rev : 0,
      deleted: !!item.deletedAt,
    }));

    return { success: true, data };
  } catch (err) {
    const appError = handleError(err);
    return { success: false, error: appError.safeMessage };
  }
}
