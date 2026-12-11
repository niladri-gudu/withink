import type { Page } from "@playwright/test";
import { MongoClient, type Db, type Document } from "mongodb";

/**
 * Direct access to the isolated E2E MongoDB.
 *
 * The Playwright webServer boots a disposable local `mongo:7` and points the app
 * at it. These helpers only ever touch that local database so a test can create
 * a *precondition* the UI cannot produce (for example, a legacy account whose
 * unlock proof was never bound). Journal content is always ciphertext and is
 * never decrypted here.
 */

const MONGO_URI =
  process.env.E2E_MONGODB_URI ||
  `mongodb://127.0.0.1:${process.env.E2E_MONGO_PORT || "27018"}/?replicaSet=rs0`;

const DB_NAME = "withink_dev";

/** Exposed for the disaster-recovery drill (still local-only, guarded above). */
export const E2E_DB_NAME = DB_NAME;
export const E2E_MONGO_URI = MONGO_URI;

// Defensive: refuse to operate on anything but the local harness.
if (
  !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(?:\/|$|\?)/.test(MONGO_URI)
) {
  throw new Error("E2E DB helper refuses a non-local MongoDB URI");
}

async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
  });
  try {
    await client.connect();
    return await fn(client.db(DB_NAME));
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * Run a callback against the isolated harness DB. Used only by the DR drill
 * (dump/restore/drop), which is skipped unless `DR_DRILL=1`.
 */
export async function withHarnessDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  return withDb(fn);
}

/** Drop the disposable harness database to simulate catastrophic loss. */
export async function dropHarnessDatabase(): Promise<void> {
  await withDb(async (db) => {
    await db.dropDatabase();
  });
}

/** Count documents in each named collection (missing collections count as 0). */
export async function collectionCounts(
  names: string[],
): Promise<Record<string, number>> {
  return withDb(async (db) => {
    const counts: Record<string, number> = {};
    for (const name of names) {
      counts[name] = await db.collection(name).countDocuments();
    }
    return counts;
  });
}

/** Index names on `entries` — used to prove a restore recreates indexes. */
export async function entriesIndexNames(): Promise<string[]> {
  return withDb(async (db) => {
    const indexes = await db.collection("entries").indexes();
    return indexes.map((index) => index.name ?? "").sort();
  });
}

/** The active account id is a non-secret, app-persisted hint. */
export async function readActiveAccountId(page: Page): Promise<string | null> {
  return await page.evaluate(() =>
    window.localStorage.getItem("withink-active-account"),
  );
}

/** Current bound master-key proof hash, or null when none is bound. */
export async function getMasterKeyProofHash(
  accountId: string,
): Promise<string | null> {
  return await withDb(async (db) => {
    const doc = await db
      .collection("clientencryptionsettings")
      .findOne<{ masterKeyProofHash?: string }>({ userId: accountId });
    if (!doc || typeof doc.masterKeyProofHash !== "string") return null;
    return doc.masterKeyProofHash || null;
  });
}

/** Simulate a legacy account that predates master-key proof binding. */
export async function unsetMasterKeyProofHash(
  accountId: string,
): Promise<void> {
  await withDb(async (db) => {
    await db
      .collection("clientencryptionsettings")
      .updateOne({ userId: accountId }, { $unset: { masterKeyProofHash: "" } });
  });
}

/** Overwrite the bound proof with a sentinel (proves it is never replaced). */
export async function setMasterKeyProofHash(
  accountId: string,
  hash: string,
): Promise<void> {
  await withDb(async (db) => {
    await db
      .collection("clientencryptionsettings")
      .updateOne({ userId: accountId }, { $set: { masterKeyProofHash: hash } });
  });
}

/** Simulate an account that never created a recovery key. */
export async function clearRecoveryMaterial(accountId: string): Promise<void> {
  await withDb(async (db) => {
    await db.collection("clientencryptionsettings").updateOne(
      { userId: accountId },
      {
        $set: {
          recoveryCodeHash: "",
          recoveryCiphertext: "",
          recoverySalt: "",
          recoveryCreatedAt: null,
        },
      },
    );
  });
}

/** Current password-wrap salt (proves a reset actually rotated the wrap). */
export async function getEncryptionSalt(
  accountId: string,
): Promise<string | null> {
  return await withDb(async (db) => {
    const doc = await db
      .collection("clientencryptionsettings")
      .findOne<{ encryptionSalt?: string }>({ userId: accountId });
    return typeof doc?.encryptionSalt === "string" ? doc.encryptionSalt : null;
  });
}

export async function countDocuments(
  collection: string,
  query: Document,
): Promise<number> {
  return await withDb((db) => db.collection(collection).countDocuments(query));
}

/**
 * Every primary key in one `diary_cache` object store. Account scoping is
 * observable from these keys (`<accountId>\0<date>`); no ciphertext is read.
 */
export async function readLocalStoreKeys(
  page: Page,
  storeName: string,
): Promise<string[]> {
  return await page.evaluate(async (store) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("diary_cache");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      if (!db.objectStoreNames.contains(store)) return [];
      return await new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const keys = tx.objectStore(store).getAllKeys();
        keys.onsuccess = () => resolve(keys.result.map(String));
        keys.onerror = () => reject(keys.error);
      });
    } finally {
      db.close();
    }
  }, storeName);
}

/** Delete the cached local profile (simulates an unavailable encryption cache). */
export async function clearLocalProfile(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("diary_cache");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      if (!db.objectStoreNames.contains("profile")) return;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("profile", "readwrite");
        tx.objectStore("profile").clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  });
}
