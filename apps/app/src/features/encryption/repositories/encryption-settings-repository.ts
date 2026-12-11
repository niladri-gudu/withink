import type { Model } from "mongoose";

import { connectDB } from "@/lib/db/mongoose";
import { getCachedValue, redis, setCachedValue } from "@/lib/redis";
import { serialize } from "@/lib/utils/serialize";

import {
  ClientEncryptionSettingsModel,
  type IClientEncryptionSettings,
} from "./encryption-settings-model";

// Short TTL so a stale value can never break the Diary Password verification
// for long. Writes go through saveSettings, which invalidates immediately.
const SETTINGS_CACHE_TTL_SECONDS = 60;

export class EncryptionSettingsRepository {
  private static getCacheKey(userId: string): string {
    return `encryption:${userId}:settings`;
  }

  /**
   * JSON caching (and `serialize`) turns `Date` fields into ISO strings, but
   * callers and the declared type expect a `Date`. Revive `recoveryCreatedAt`
   * on every read path so `settings.recoveryCreatedAt?.toISOString()` can never
   * throw on a cached (or just-serialized) value.
   */
  private static reviveDates(
    settings: IClientEncryptionSettings | null,
  ): IClientEncryptionSettings | null {
    if (!settings) return null;
    const raw = settings.recoveryCreatedAt as unknown;
    return {
      ...settings,
      recoveryCreatedAt:
        raw == null
          ? null
          : raw instanceof Date
            ? raw
            : new Date(raw as string),
    } as IClientEncryptionSettings;
  }

  /**
   * Reads the user's client-encryption settings.
   *
   * Cached for a short TTL (60s) and invalidated on every write, so reads on
   * the app-layout critical path (every navigation) hit Redis instead of Mongo.
   * A poisoned value self-heals within the TTL and can never survive a save.
   */
  static async getSettings(
    userId: string,
  ): Promise<IClientEncryptionSettings | null> {
    const cacheKey = this.getCacheKey(userId);
    const cached = await getCachedValue<IClientEncryptionSettings>(cacheKey);
    if (cached !== null) {
      return this.reviveDates(cached);
    }

    await connectDB();
    const settings = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    )
      .findOne({ userId })
      .lean();
    const serialized = serialize(settings) as IClientEncryptionSettings | null;

    if (serialized !== null) {
      await setCachedValue(cacheKey, serialized, SETTINGS_CACHE_TTL_SECONDS);
    }

    return this.reviveDates(serialized);
  }

  static async saveSettings(
    userId: string,
    data: Partial<Omit<IClientEncryptionSettings, "userId">>,
  ): Promise<IClientEncryptionSettings> {
    await connectDB();

    const settings = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    ).findOneAndUpdate(
      { userId },
      {
        $set: data,
        $setOnInsert: { userId },
      },
      { upsert: true, new: true, lean: true },
    );

    // Drop any previously cached value so readers never see stale settings.
    await this.invalidateCache(userId);

    return this.reviveDates(
      serialize(settings) as unknown as IClientEncryptionSettings,
    ) as IClientEncryptionSettings;
  }

  /**
   * Compare-and-set binding of the master-key proof hash. Only writes when no
   * proof is currently bound, so two concurrent bind requests cannot overwrite
   * one another — the loser re-reads and verifies against the winner's hash.
   * Returns true when this call performed the bind.
   */
  static async bindMasterKeyProofIfAbsent(
    userId: string,
    masterKeyProofHash: string,
  ): Promise<boolean> {
    await connectDB();
    const result = await (
      ClientEncryptionSettingsModel as Model<IClientEncryptionSettings>
    ).updateOne(
      {
        userId,
        $or: [
          { masterKeyProofHash: { $exists: false } },
          { masterKeyProofHash: null },
          { masterKeyProofHash: "" },
        ],
      },
      { $set: { masterKeyProofHash } },
    );
    await this.invalidateCache(userId);
    return (result.matchedCount ?? 0) > 0;
  }

  static async invalidateCache(userId: string): Promise<void> {
    if (!redis) return;
    try {
      const cacheKey = this.getCacheKey(userId);
      await redis.del(cacheKey);
    } catch {
      // Gracefully continue if Redis fails
    }
  }
}
