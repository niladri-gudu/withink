import { revalidateTag } from "next/cache";
import type { Model } from "mongoose";

import { connectDB } from "@/lib/db/mongoose";
import {
  getRequestUserEntryVersion,
  setRequestUserEntryVersion,
} from "@/lib/entry-version-cache";
import {
  getCachedValue,
  incrementCachedValue,
  setCachedValue,
} from "@/lib/redis";
import { addDays, getLocalDateString, isDateString } from "@/lib/utils/date";
import { serialize } from "@/lib/utils/serialize";

import { EntryConflictError } from "./entry-conflict";
import { EntryModel, type IEntry } from "./entry-model";

/** Only live (non-tombstoned) entries are visible to reads and exports. */
const LIVE = { deletedAt: null } as const;

/** Normalize a legacy row (no `rev`) to revision 0 for comparisons. */
function revOf(entry: { rev?: number } | null | undefined): number {
  return typeof entry?.rev === "number" ? entry.rev : 0;
}

/** Mongo duplicate-key (E11000) — a tombstone won the upsert race. */
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: number }).code === 11000
  );
}

const HOT_ENTRY_CACHE_TTL_SECONDS = 120;
const ARCHIVE_ENTRY_CACHE_TTL_SECONDS = 7200;
const LIST_CACHE_TTL_SECONDS = 120;

function getEntryCacheTtlSeconds(date: string, localToday?: string) {
  const today = isDateString(localToday) ? localToday : getLocalDateString();
  const yesterday = addDays(today, -1);

  if (date === today || date === yesterday) {
    return HOT_ENTRY_CACHE_TTL_SECONDS;
  }

  return ARCHIVE_ENTRY_CACHE_TTL_SECONDS;
}

export interface EntryInsightsMeta {
  date: string;
  wordCount: number;
  mood: number | null;
  createdAt: Date;
}

/** JSON-safe cache shape for `getNotebookUsage` (Map is not serializable). */
type NotebookUsageCache = [
  notebookId: string,
  usage: { count: number; lastWrittenAt: string | null },
][];

export class EntryRepository {
  // Sentinel stored in Redis for "no entry exists" so empty-day reads are
  // served from cache instead of re-hitting Mongo on every request. Stored
  // values are JSON-encoded, so this plain string can never collide with a
  // serialized entry object.
  private static readonly NULL_ENTRY_SENTINEL = "__withink_null__";

  /**
   * Escapes user input before embedding it in a Mongo $regex. Raw input
   * would let special characters throw or craft backtracking patterns that
   * pin DB CPU (ReDoS) across the whole collection scan.
   */
  private static escapeRegExp(input: string): string {
    return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  static async getUserEntryVersion(userId: string): Promise<number> {
    // Request-memoized: the dashboard reads today, yesterday, the date list,
    // and the flashback, all keyed off this same version.
    return await getRequestUserEntryVersion(userId);
  }

  /**
   * Bumps the user's cache version so all version-keyed structures (entry
   * reads, page lists, stats, dates) are re-read from Mongo on their next
   * access. Returns the new version so callers can write hot entries under it
   * without an extra Redis GET.
   *
   * Render-safe: contains no Next cache APIs, so it may run inside RSC
   * renders (e.g. the notebooks bootstrap backfill).
   */
  static async bumpUserEntryVersion(userId: string): Promise<number | null> {
    const newVersion = await incrementCachedValue(`entries:${userId}:version`);
    // Keep the request-scoped memo in sync when a render-time backfill bumps
    // the version, so later reads in the same request use the new namespace.
    if (newVersion !== null) {
      await setRequestUserEntryVersion(userId, newVersion);
    }
    return newVersion;
  }

  /**
   * Bumps the version AND invalidates derived `use cache` views (insights).
   * The tag call is illegal during render, so render-time paths (bootstrap
   * backfill) use bumpUserEntryVersion instead — entry writes go through
   * this one from actions/route handlers only.
   */
  static async invalidateUserEntryCache(
    userId: string,
  ): Promise<number | null> {
    const newVersion = await this.bumpUserEntryVersion(userId);
    // Invalidate any cached derived views (e.g. insights) for this user. The
    // profile arg is required by Next 16's revalidateTag signature; the
    // re-fetched entry re-applies its own cacheLife on the next render.
    revalidateTag(`insights:${userId}`, "default");
    return newVersion;
  }

  static async getEntry(
    userId: string,
    date: string,
    localToday?: string,
  ): Promise<IEntry | null> {
    const version = await this.getUserEntryVersion(userId);
    const cacheKey = `entries:${userId}:v${version}:entry:${date}`;

    // 1. Try fetching from Redis cache. A stored sentinel means "confirmed
    //    empty" — without it, cached nulls are indistinguishable from misses
    //    and every dashboard read of an empty day pays a Mongo findOne.
    const cached = await getCachedValue<IEntry | string | null>(cacheKey);
    if (cached !== null && cached !== undefined) {
      return cached === EntryRepository.NULL_ENTRY_SENTINEL
        ? null
        : (cached as IEntry);
    }

    // 2. Fallback to MongoDB
    await connectDB();
    const entry = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .findOne({ userId, date, ...LIVE })
      .lean();
    const serializedEntry = serialize(entry);

    // 3. Cache the result (including confirmed-empty days via the sentinel)
    const ttl = getEntryCacheTtlSeconds(date, localToday);
    await setCachedValue(
      cacheKey,
      serializedEntry ?? EntryRepository.NULL_ENTRY_SENTINEL,
      ttl,
    );

    return serializedEntry;
  }

  /**
   * Persists an entry with optional optimistic concurrency.
   *
   * `baseRev` is the server revision the client's edit is based on. When it is
   * present, the write is applied only if the row is still alive and at that
   * revision; otherwise `EntryConflictError` is thrown so the caller can pull
   * and resolve explicitly. A brand-new local entry omits `baseRev`. The
   * legacy path (no `baseRev`, older clients) keeps last-write-wins but can
   * never overwrite a deletion tombstone.
   */
  static async saveEntry(
    userId: string,
    date: string,
    data: Partial<Omit<IEntry, "userId" | "date">>,
    localToday?: string,
    options?: { baseRev?: number; restore?: boolean },
  ): Promise<IEntry> {
    await connectDB();
    const model = EntryModel as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const baseRev = options?.baseRev;
    const restore = options?.restore === true;

    // Read the row (including tombstones) to decide the write shape. The
    // atomic filters below — not this read — are the real race guard.
    const current = await model.findOne({ userId, date }).lean();
    const currentRev = revOf(current);

    if (current?.deletedAt && !restore) {
      throw new EntryConflictError(
        "deleted",
        currentRev,
        "This entry was deleted on another device. Pull the latest and try again.",
      );
    }

    if (baseRev !== undefined && !restore) {
      if (!current || current.deletedAt) {
        throw new EntryConflictError(
          current?.deletedAt ? "deleted" : "conflict",
          currentRev,
          current?.deletedAt
            ? "This entry was deleted on another device. Pull the latest and try again."
            : "This entry changed on another device. Pull the latest and try again.",
        );
      }
      if (currentRev !== baseRev) {
        throw new EntryConflictError(
          "conflict",
          currentRev,
          "This entry changed on another device. Pull the latest and try again.",
        );
      }

      const updated = await model.findOneAndUpdate(
        { userId, date, ...LIVE, rev: baseRev },
        { $set: data, $inc: { rev: 1 } },
        { new: true, lean: true },
      );
      if (!updated) {
        // Another writer won between the read and the conditional update.
        const latest = await model.findOne({ userId, date }).lean();
        throw new EntryConflictError(
          latest?.deletedAt ? "deleted" : "conflict",
          revOf(latest),
          latest?.deletedAt
            ? "This entry was deleted on another device. Pull the latest and try again."
            : "This entry changed on another device. Pull the latest and try again.",
        );
      }
      return await this.commitSavedEntry(userId, updated, date, localToday);
    }

    if (restore) {
      // Explicit restoration of a tombstoned entry. Only allowed over the
      // revision the client saw (or when no tombstone exists). A restore must
      // never silently clobber a newer *live* edit on another device.
      if (current && !current.deletedAt && baseRev !== undefined) {
        if (currentRev !== baseRev) {
          throw new EntryConflictError(
            "conflict",
            currentRev,
            "This entry changed on another device. Pull the latest and try again.",
          );
        }
      }
      const filter = current?.deletedAt
        ? { userId, date, rev: baseRev ?? currentRev, deletedAt: { $ne: null } }
        : { userId, date };
      const updated = await model.findOneAndUpdate(
        filter,
        {
          $set: { ...data, deletedAt: null },
          $setOnInsert: { userId, date },
          $inc: { rev: 1 },
        },
        { new: true, upsert: !current?.deletedAt, lean: true },
      );
      if (!updated) {
        const latest = await model.findOne({ userId, date }).lean();
        throw new EntryConflictError(
          "conflict",
          revOf(latest),
          "This entry changed on another device. Pull the latest and try again.",
        );
      }
      return await this.commitSavedEntry(userId, updated, date, localToday);
    }

    // Legacy/no-baseRev path: last-write-wins for older clients, but never
    // over a tombstone. The filter keeps deleted rows from matching; a
    // duplicate-key result means a tombstone appeared during the race.
    try {
      const updated = await model.findOneAndUpdate(
        { userId, date, ...LIVE },
        {
          $set: data,
          $setOnInsert: { userId, date },
          $inc: { rev: 1 },
        },
        { new: true, upsert: true, lean: true },
      );
      return await this.commitSavedEntry(userId, updated, date, localToday);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const latest = await model.findOne({ userId, date }).lean();
        throw new EntryConflictError(
          "deleted",
          revOf(latest),
          "This entry was deleted on another device. Pull the latest and try again.",
        );
      }
      throw error;
    }
  }

  /** Shared post-write cache maintenance for every successful save path. */
  private static async commitSavedEntry(
    userId: string,
    entry: IEntry,
    date: string,
    localToday?: string,
  ): Promise<IEntry> {
    const serializedEntry = serialize(entry);
    const newVersion = await this.invalidateUserEntryCache(userId);
    const resolvedVersion = newVersion ?? 1;
    const newCacheKey = `entries:${userId}:v${resolvedVersion}:entry:${date}`;
    const ttl = getEntryCacheTtlSeconds(date, localToday);
    await setCachedValue(newCacheKey, serializedEntry, ttl);
    return serializedEntry;
  }

  /**
   * Reads an entry including deletion tombstones. Used by the sync engine to
   * classify a rejected push (conflict vs deleted) without exposing deleted
   * content to normal reads.
   */
  static async getEntryIncludingDeleted(
    userId: string,
    date: string,
  ): Promise<IEntry | null> {
    await connectDB();
    const entry = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .findOne({ userId, date })
      .lean();
    return serialize(entry);
  }

  private static async findEntriesPage(
    query: Record<string, unknown>,
    page: number,
    limit: number,
  ): Promise<[IEntry[], number]> {
    // Projection mirrors the search branch: timeline rows never need the bulky
    // ciphertext blobs.
    const [entries, total] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (EntryModel as any)
        .find(query, { userId: 0, contentHtml: 0, contentJson: 0 })
        .sort({ date: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (EntryModel as any).countDocuments(query),
    ]);
    return [entries as IEntry[], total as number];
  }

  static async getEntriesPage(
    userId: string,
    page: number,
    limit: number,
    filters?: {
      search?: string;
      mood?: number | null;
      timeFilter?: "all" | "week" | "month";
      today?: string;
      /** Timeline scoped to one notebook (entries-page filter). */
      notebookId?: string;
    },
  ): Promise<{ entries: IEntry[]; total: number }> {
    await connectDB();

    const query: any = { userId, ...LIVE }; // eslint-disable-line @typescript-eslint/no-explicit-any

    if (filters?.mood) {
      query.mood = filters.mood;
    }

    if (filters?.notebookId) {
      query.notebookId = filters.notebookId;
    }

    if (filters?.timeFilter && filters.timeFilter !== "all") {
      const todayStr = filters.today || getLocalDateString();
      if (filters.timeFilter === "week") {
        query.date = { $gte: addDays(todayStr, -7), $lte: todayStr };
      } else if (filters.timeFilter === "month") {
        query.date = { $gte: addDays(todayStr, -30), $lte: todayStr };
      }
    }

    const hasFilters = !!(
      filters?.mood ||
      (filters?.timeFilter && filters.timeFilter !== "all") ||
      filters?.search ||
      filters?.notebookId
    );

    if (filters?.search) {
      // Search is pushed down to Mongo (title / plaintext content / ISO date)
      // so we never load the user's entire collection — including the large
      // contentHtml/contentJson blobs — into memory per keystroke. Zero-knowledge
      // users don't reach this path (their search runs client-side over the
      // IndexedDB cache); their ciphertext never matches a server regex anyway.
      const q = filters.search.trim();
      if (q) {
        // Escape metacharacters so user input can't throw or craft
        // backtracking patterns inside mongod.
        const safe = this.escapeRegExp(q);
        query.$or = [
          { title: { $regex: safe, $options: "i" } },
          { contentText: { $regex: safe, $options: "i" } },
          { date: { $regex: safe, $options: "i" } },
        ];
      }
      const [entries, total] = await this.findEntriesPage(query, page, limit);
      return serialize({ entries, total });
    }

    if (!hasFilters) {
      const version = await this.getUserEntryVersion(userId);
      const cacheKey = `entries:${userId}:v${version}:page:${page}:${limit}`;
      const cached = await getCachedValue<{ entries: IEntry[]; total: number }>(
        cacheKey,
      );
      if (cached !== null) {
        return cached;
      }

      const [entries, total] = await this.findEntriesPage(query, page, limit);

      const serializedResult = serialize({ entries, total });
      await setCachedValue(cacheKey, serializedResult, LIST_CACHE_TTL_SECONDS);
      return serializedResult;
    } else {
      const [entries, total] = await this.findEntriesPage(query, page, limit);
      return serialize({ entries, total });
    }
  }

  /** Lightweight metadata rows for insights aggregation (no content blobs). */
  static async getMetadataForInsights(
    userId: string,
  ): Promise<EntryInsightsMeta[]> {
    await connectDB();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const docs = await (EntryModel as any)
      .find(
        { userId, ...LIVE },
        { date: 1, wordCount: 1, mood: 1, createdAt: 1 },
      )
      .sort({ date: 1 })
      .lean();
    return docs as EntryInsightsMeta[];
  }

  static async getEntryStats(userId: string): Promise<{
    totalEntries: number;
    totalWords: number;
    averageWords: number;
  }> {
    const version = await this.getUserEntryVersion(userId);
    const cacheKey = `entries:${userId}:v${version}:stats`;
    const cached = await getCachedValue<{
      totalEntries: number;
      totalWords: number;
      averageWords: number;
    }>(cacheKey);
    if (cached !== null) {
      return cached;
    }

    await connectDB();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const statsArray = await (EntryModel as any).aggregate([
      { $match: { userId, ...LIVE } },
      {
        $group: {
          _id: null,
          totalEntries: { $sum: 1 },
          totalWords: { $sum: { $ifNull: ["$wordCount", 0] } },
        },
      },
      {
        $project: {
          _id: 0,
          totalEntries: 1,
          totalWords: 1,
          averageWords: {
            $cond: [
              { $gt: ["$totalEntries", 0] },
              { $round: [{ $divide: ["$totalWords", "$totalEntries"] }, 0] },
              0,
            ],
          },
        },
      },
    ]);

    const stats = statsArray[0] || {
      totalEntries: 0,
      totalWords: 0,
      averageWords: 0,
    };
    const serializedResult = serialize(stats);
    await setCachedValue(cacheKey, serializedResult, LIST_CACHE_TTL_SECONDS);
    return serializedResult;
  }

  static async getEntryDates(
    userId: string,
  ): Promise<{ date: string; mood: number | null; wordCount: number }[]> {
    const version = await this.getUserEntryVersion(userId);
    const cacheKey = `entries:${userId}:v${version}:dates`;
    const cached =
      await getCachedValue<
        { date: string; mood: number | null; wordCount: number }[]
      >(cacheKey);
    if (cached !== null) {
      return cached;
    }

    await connectDB();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dates = await (EntryModel as any)
      .find({ userId, ...LIVE }, { date: 1, mood: 1, wordCount: 1 })
      .sort({ date: -1 })
      .lean();
    const serializedResult = serialize(dates);
    await setCachedValue(cacheKey, serializedResult, LIST_CACHE_TTL_SECONDS);
    return serializedResult;
  }

  /**
   * Returns every entry for a user in chronological order.
   * Reads directly from MongoDB (no cache) so exports always reflect the
   * complete, current dataset rather than a partial cached page.
   */
  static async getAllEntries(userId: string): Promise<IEntry[]> {
    await connectDB();
    const entries = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .find({ userId, ...LIVE })
      .sort({ date: 1 })
      .lean();
    return serialize(entries);
  }

  /**
   * Returns every entry WITHOUT the bulky Tiptap `contentJson` blob. Used by the
   * media lightbox, which only scans `contentHtml` for image URLs — shipping the
   * JSON ciphertext for the whole journal on every lightbox open is wasted
   * bandwidth. Deletes re-fetch the full entry on demand.
   */
  static async getAllEntriesForMedia(userId: string): Promise<IEntry[]> {
    await connectDB();
    const entries = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .find(
        { userId, ...LIVE },
        {
          date: 1,
          title: 1,
          mood: 1,
          wordCount: 1,
          contentHtml: 1,
          contentText: 1,
          updatedAt: 1,
        },
      )
      .sort({ date: 1 })
      .lean();
    return serialize(entries);
  }

  static async getSyncList(userId: string): Promise<
    {
      date: string;
      updatedAt: Date;
      rev: number;
      deletedAt: Date | null;
    }[]
  > {
    // Version-keyed like every other list read, so any save/delete invalidates
    // it automatically. This is on the background-sync hot path (called on
    // every pull), so a stale short-TTL read beats a full Mongo scan.
    const version = await this.getUserEntryVersion(userId);
    const cacheKey = `entries:${userId}:v${version}:sync-list`;
    const cached = await getCachedValue<
      {
        date: string;
        updatedAt: string;
        rev: number;
        deletedAt: string | null;
      }[]
    >(cacheKey);
    if (cached !== null) {
      return cached as unknown as {
        date: string;
        updatedAt: Date;
        rev: number;
        deletedAt: Date | null;
      }[];
    }

    await connectDB();
    // Deliberately includes tombstones: other devices must learn about the
    // deletion from the manifest so they can purge their local copy even if
    // they reconnect long after the delete.
    const entries = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .find({ userId }, { date: 1, updatedAt: 1, rev: 1, deletedAt: 1 })
      .sort({ date: -1 })
      .lean();
    const serializedResult = serialize(entries);
    await setCachedValue(cacheKey, serializedResult, LIST_CACHE_TTL_SECONDS);
    return serializedResult;
  }

  /**
   * Soft-deletes an entry by stamping a deletion tombstone and clearing its
   * content. The tombstone keeps the `(userId, date)` unique row alive so a
   * stale queued push can be recognised and rejected instead of re-creating
   * the entry. Idempotent: deleting an already-deleted or missing entry is a
   * safe no-op that returns false.
   */
  static async deleteEntry(
    userId: string,
    date: string,
    deletedAt: Date = new Date(),
  ): Promise<boolean> {
    await connectDB();

    const updated = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .findOneAndUpdate(
        { userId, date, ...LIVE },
        {
          $set: {
            deletedAt,
            // Do not retain deleted journal content in a "deleted" row.
            title: "",
            contentHtml: "",
            contentText: "",
            contentJson: "",
            wordCount: 0,
            mood: null,
          },
          $inc: { rev: 1 },
        },
        { new: true, lean: true },
      );

    if (!updated) return false;

    await this.invalidateUserEntryCache(userId);
    return true;
  }

  /**
   * Removes tombstones older than the retention cutoff. Callers must use a
   * window comfortably longer than any device's realistic offline period;
   * purging too early would let a stale device resurrect an entry.
   */
  static async purgeTombstones(olderThan: Date): Promise<number> {
    await connectDB();
    const result = await (EntryModel as Model<IEntry>).deleteMany({
      deletedAt: { $ne: null, $lt: olderThan },
    });
    return result?.deletedCount ?? 0;
  }

  // ---------------------------------------------------------------------
  // Notebook filing (see features/notebooks). Entries stay unique per
  // (userId, date); notebookId only records which notebook an entry is
  // filed under and never participates in the save/upsert path — it is
  // set at creation via saveEntry's payload or by explicit moves below.
  // ---------------------------------------------------------------------

  /** Entries filed in one notebook (delete-notebook guard). */
  static async countByNotebook(
    userId: string,
    notebookId: string,
  ): Promise<number> {
    if (!notebookId) return 0;
    await connectDB();
    const count = await (EntryModel as Model<IEntry>).countDocuments({
      userId,
      notebookId,
      ...LIVE,
    });
    return count;
  }

  /**
   * Per-notebook entry counts + last-written timestamps for the notebooks
   * page. Legacy rows (notebookId null) are backfilled to the default
   * notebook during bootstrap, so a null group here is defensive only.
   */
  static async getNotebookUsage(
    userId: string,
  ): Promise<Map<string, { count: number; lastWrittenAt: string | null }>> {
    // This aggregate runs on /entries, /notebooks and the editor route. It is
    // version-keyed like the other list reads, so any entry write invalidates
    // it automatically instead of paying a Mongo aggregation per navigation.
    const version = await this.getUserEntryVersion(userId);
    const cacheKey = `entries:${userId}:v${version}:notebook-usage`;
    const cached = await getCachedValue<NotebookUsageCache>(cacheKey);
    if (cached !== null) {
      return new Map(cached);
    }

    await connectDB();
    const rows = await (EntryModel as Model<IEntry>).aggregate<{
      _id: string | null;
      count: number;
      lastWrittenAt: Date | null;
    }>([
      { $match: { userId: { $eq: userId }, ...LIVE } },
      {
        $group: {
          _id: "$notebookId",
          count: { $sum: 1 },
          lastWrittenAt: { $max: "$updatedAt" },
        },
      },
    ]);

    const usage = new Map<
      string,
      { count: number; lastWrittenAt: string | null }
    >();
    for (const row of rows) {
      if (!row?._id) continue;
      usage.set(String(row._id), {
        count: row.count ?? 0,
        lastWrittenAt: row.lastWrittenAt
          ? new Date(row.lastWrittenAt).toISOString()
          : null,
      });
    }

    await setCachedValue(
      cacheKey,
      Array.from(usage.entries()),
      LIST_CACHE_TTL_SECONDS,
    );
    return usage;
  }

  /**
   * Fetches the full documents for a bounded set of dates in one query.
   *
   * Backs the zero-knowledge sync engine's bulk pull, which used to call the
   * single-entry action once per stale date (each with its own session, lock
   * and version lookups). Deliberately uncached: a bulk `$in` over the
   * primary compound index is one cheap Mongo read.
   */
  static async getEntriesByIds(
    userId: string,
    dates: string[],
  ): Promise<IEntry[]> {
    if (dates.length === 0) return [];
    await connectDB();
    const entries = await (EntryModel as any) // eslint-disable-line @typescript-eslint/no-explicit-any
      .find({ userId, date: { $in: dates }, ...LIVE })
      .lean();
    return serialize(entries);
  }

  /**
   * One-time legacy backfill: files pre-notebooks entries (notebookId null)
   * into the user's default notebook. Indexed by the {userId, notebookId}
   * compound index; a no-op once every row has been claimed.
   */
  static async backfillNullNotebooks(
    userId: string,
    defaultNotebookId: string,
  ): Promise<number> {
    await connectDB();
    const result = await (EntryModel as Model<IEntry>).updateMany(
      { userId, notebookId: null, ...LIVE },
      { $set: { notebookId: defaultNotebookId } },
    );
    return result?.modifiedCount ?? 0;
  }

  /**
   * Moves an entry between notebooks. Only ever called from the explicit
   * move action — autosave payloads never change an existing entry's
   * notebook (edit-grandfathering for filing, mirroring the date rules).
   * Bumps the entries version so timeline/calendar caches re-read.
   */
  static async setEntryNotebook(
    userId: string,
    date: string,
    notebookId: string,
  ): Promise<boolean> {
    await connectDB();
    const updated = await (EntryModel as Model<IEntry>).findOneAndUpdate(
      { userId, date, ...LIVE },
      { $set: { notebookId } },
      { new: true },
    );
    if (!updated) return false;

    await this.invalidateUserEntryCache(userId);
    return true;
  }
}
