/**
 * Pure cross-system consistency logic: MongoDB references vs. object storage.
 *
 * Zero-knowledge constraint: journal image references live ONLY inside the
 * encrypted entry HTML/JSON, so the server cannot map a journal object to an
 * entry without the user's master key. This module therefore:
 *
 *   - definitively verifies the references the server CAN read
 *     (`user.image` avatars and `feedback.imageUrl` attachments);
 *   - detects orphaned objects (an object whose owning account no longer
 *     exists), which is how deletion residue and cross-system drift surface;
 *   - reports journal objects as "unverifiable by design" rather than guessing.
 *
 * It never decrypts anything and operates only on keys, ids and metadata.
 */

import { keyFromMediaUrl, parseObjectKey } from "./lib.mjs";

/**
 * @param {object} input
 * @param {Array<{key: string, size?: number}>} input.objects  Bucket listing.
 * @param {Array<{id: string}>} input.users  Live account ids (normalized).
 * @param {Array<{source: string, ownerId: string, url: string}>} input.serverRefs
 *   Server-readable references to objects.
 * @param {"" | "dev-"} input.expectedEnvPrefix  Prefix the target env must use.
 * @param {string} input.publicBase  R2_PUBLIC_URL (for legacy public URLs).
 */
export function classifyConsistency({
  objects,
  users,
  serverRefs,
  expectedEnvPrefix,
  publicBase,
}) {
  const userIds = new Set(users.map((user) => String(user.id)));
  const objectByKey = new Map(objects.map((object) => [object.key, object]));

  const orphanedObjects = [];
  const unparsableKeys = [];
  const envPrefixMismatches = [];
  const journalObjectsByUser = new Map();
  let journalObjectCount = 0;

  for (const object of objects) {
    const parsed = parseObjectKey(object.key);
    if (!parsed) {
      unparsableKeys.push(object.key);
      continue;
    }
    if (parsed.envPrefix !== expectedEnvPrefix) {
      envPrefixMismatches.push({
        key: object.key,
        found: parsed.envPrefix,
        expected: expectedEnvPrefix,
      });
      continue;
    }
    if (!userIds.has(parsed.userId)) {
      orphanedObjects.push({
        key: object.key,
        userId: parsed.userId,
        category: parsed.category,
        size: object.size ?? 0,
      });
      continue;
    }
    if (parsed.category === "journal") {
      journalObjectCount += 1;
      journalObjectsByUser.set(
        parsed.userId,
        (journalObjectsByUser.get(parsed.userId) ?? 0) + 1,
      );
    }
  }

  const missingReferences = [];
  const crossTenantReferences = [];
  const externalReferences = [];
  let checkedReferences = 0;

  for (const ref of serverRefs) {
    const key = keyFromMediaUrl(ref.url, { publicBase });
    if (!key) {
      externalReferences.push(ref);
      continue;
    }
    checkedReferences += 1;
    const parsed = parseObjectKey(key);
    if (!parsed) {
      unparsableKeys.push(key);
      continue;
    }
    if (parsed.userId !== String(ref.ownerId)) {
      crossTenantReferences.push({
        source: ref.source,
        ownerId: String(ref.ownerId),
        key,
        keyOwnerId: parsed.userId,
      });
    }
    if (!objectByKey.has(key)) {
      missingReferences.push({
        source: ref.source,
        ownerId: String(ref.ownerId),
        key,
      });
    }
  }

  const hardFindings =
    orphanedObjects.length +
    unparsableKeys.length +
    envPrefixMismatches.length +
    missingReferences.length +
    crossTenantReferences.length;

  return {
    ok: hardFindings === 0,
    summary: {
      objectCount: objects.length,
      userCount: userIds.size,
      checkedServerReferences: checkedReferences,
      externalReferences: externalReferences.length,
      orphanedObjects: orphanedObjects.length,
      unparsableKeys: unparsableKeys.length,
      envPrefixMismatches: envPrefixMismatches.length,
      missingReferences: missingReferences.length,
      crossTenantReferences: crossTenantReferences.length,
      journalObjectsUnverifiable: journalObjectCount,
    },
    orphanedObjects,
    unparsableKeys,
    envPrefixMismatches,
    missingReferences,
    crossTenantReferences,
    journalObjectsUnverifiable: {
      count: journalObjectCount,
      byUser: Object.fromEntries(
        [...journalObjectsByUser.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        ),
      ),
      reason:
        "Journal image references are inside encrypted entry content; the " +
        "server cannot verify them without the user's master key.",
    },
  };
}

/**
 * Normalize Mongo `user` documents into the shape the classifier expects.
 * Better Auth may store the id as `id` (string) and/or `_id` (ObjectId|string).
 */
export function normalizeUsers(docs) {
  const byId = new Map();
  for (const doc of docs) {
    const id = doc.id ?? doc._id;
    if (id == null) continue;
    byId.set(String(id), { id: String(id), image: doc.image ?? null });
  }
  return [...byId.values()];
}

/** Build server-readable references from normalized users + feedback docs. */
export function buildServerRefs({ users, feedback }) {
  const refs = [];
  for (const user of users) {
    if (typeof user.image === "string" && user.image.length > 0) {
      refs.push({
        source: "user.image",
        ownerId: user.id,
        url: user.image,
      });
    }
  }
  for (const doc of feedback) {
    if (typeof doc.imageUrl === "string" && doc.imageUrl.length > 0) {
      refs.push({
        source: "feedback.imageUrl",
        ownerId: String(doc.userId),
        url: doc.imageUrl,
      });
    }
  }
  return refs;
}
