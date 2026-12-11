/**
 * Testable core of the R2 backup-bucket mirror.
 *
 * The CLI (`r2-mirror.mjs`) supplies real S3 clients; tests supply tiny fakes.
 * The contract: READ the source bucket only, WRITE the backup bucket only,
 * never delete either. Each copied object is re-HEADed and its length and
 * stored `withink-sha256` are verified, so a truncated or corrupted copy is a
 * failure, not a silent success.
 */

import { listAllObjects, sha256 } from "./lib.mjs";

async function headOrNull(client, HeadObjectCommand, bucket, key) {
  try {
    return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  } catch (error) {
    if (error?.$metadata?.httpStatusCode === 404 || error?.name === "NotFound") {
      return null;
    }
    throw error;
  }
}

/**
 * @param {object} input
 * @param {object} input.source S3 client-like object with `.send`.
 * @param {object} input.backup S3 client-like object with `.send`.
 * @param {string} input.sourceBucket
 * @param {string} input.backupBucket
 * @param {object} input.commands `{GetObjectCommand,HeadObjectCommand,PutObjectCommand}`.
 * @param {string} [input.prefix]
 * @param {boolean} [input.dryRun]
 * @param {Function} [input.listObjects] injectable (defaults to listAllObjects).
 * @param {Function} [input.hash] injectable (defaults to sha256).
 */
export async function mirrorBuckets({
  source,
  backup,
  sourceBucket,
  backupBucket,
  commands,
  prefix = "",
  dryRun = false,
  listObjects = listAllObjects,
  hash = sha256,
}) {
  const { GetObjectCommand, HeadObjectCommand, PutObjectCommand } = commands;
  const totals = { scanned: 0, copied: 0, skipped: 0, failed: 0, bytes: 0 };
  const failures = [];

  const objects = await listObjects(source, sourceBucket, prefix);

  for (const object of objects) {
    totals.scanned += 1;
    try {
      const got = await source.send(
        new GetObjectCommand({ Bucket: sourceBucket, Key: object.key }),
      );
      const body = Buffer.from(await got.Body.transformToByteArray());
      const digest = hash(body);
      totals.bytes += body.length;

      const existing = await headOrNull(
        backup,
        HeadObjectCommand,
        backupBucket,
        object.key,
      );
      if (existing?.Metadata?.["withink-sha256"] === digest) {
        totals.skipped += 1;
        continue;
      }

      if (dryRun) {
        totals.copied += 1;
        continue;
      }

      await backup.send(
        new PutObjectCommand({
          Bucket: backupBucket,
          Key: object.key,
          Body: body,
          ContentType: got.ContentType,
          CacheControl: got.CacheControl,
          ContentEncoding: got.ContentEncoding,
          ContentDisposition: got.ContentDisposition,
          Metadata: {
            ...(got.Metadata ?? {}),
            "withink-sha256": digest,
            "withink-source-etag": String(got.ETag ?? "").replace(/"/g, ""),
          },
        }),
      );

      const verified = await headOrNull(
        backup,
        HeadObjectCommand,
        backupBucket,
        object.key,
      );
      if (
        !verified ||
        verified.ContentLength !== body.length ||
        verified.Metadata?.["withink-sha256"] !== digest
      ) {
        totals.failed += 1;
        failures.push(object.key);
        continue;
      }
      totals.copied += 1;
    } catch {
      totals.failed += 1;
      failures.push(object.key);
    }
  }

  return { totals, failures, objectCount: objects.length };
}
