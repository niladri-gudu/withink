// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from "@aws-sdk/client-s3";

import { mirrorBuckets } from "./r2-mirror-lib.mjs";

const commands = {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  ListObjectsV2Command,
};

function notFound() {
  return Object.assign(new Error("NotFound"), {
    name: "NotFound",
    $metadata: { httpStatusCode: 404 },
  });
}

/**
 * Minimal fake S3 client backed by a Map. `corruptPut` truncates the stored
 * body to simulate an incomplete copy so verification can be exercised.
 */
function makeClient(store, { corruptPut = false } = {}) {
  return {
    async send(command) {
      if (command instanceof GetObjectCommand) {
        const entry = store.get(command.input.Key);
        if (!entry) throw notFound();
        return {
          Body: { transformToByteArray: async () => entry.body },
          ContentType: entry.contentType,
          CacheControl: entry.cacheControl,
          Metadata: entry.metadata,
          ETag: '"etag"',
        };
      }
      if (command instanceof HeadObjectCommand) {
        const entry = store.get(command.input.Key);
        if (!entry) throw notFound();
        return { ContentLength: entry.body.length, Metadata: entry.metadata };
      }
      if (command instanceof PutObjectCommand) {
        const body = Buffer.from(command.input.Body);
        store.set(command.input.Key, {
          body: corruptPut ? body.subarray(0, Math.max(0, body.length - 1)) : body,
          contentType: command.input.ContentType,
          cacheControl: command.input.CacheControl,
          metadata: command.input.Metadata,
        });
        return {};
      }
      if (command instanceof ListObjectsV2Command) {
        return {
          Contents: [...store.keys()].map((key) => ({ Key: key })),
          IsTruncated: false,
        };
      }
      throw new Error(`unexpected command ${command.constructor.name}`);
    },
  };
}

function seed() {
  const source = new Map();
  source.set("journal/u1/a.jpg", {
    body: Buffer.from("image-a"),
    contentType: "image/jpeg",
    cacheControl: "max-age=31536000",
    metadata: { original: "y" },
  });
  source.set("avatars/u1/b.png", {
    body: Buffer.from("image-b"),
    contentType: "image/png",
    metadata: {},
  });
  return source;
}

describe("mirrorBuckets", () => {
  it("copies every object, preserving metadata, and verifies checksums", async () => {
    const sourceStore = seed();
    const backupStore = new Map();
    const result = await mirrorBuckets({
      source: makeClient(sourceStore),
      backup: makeClient(backupStore),
      sourceBucket: "primary",
      backupBucket: "backup",
      commands,
      listObjects: async () => [...sourceStore.keys()].map((key) => ({ key })),
    });
    expect(result.totals).toMatchObject({ copied: 2, failed: 0, skipped: 0 });
    expect(backupStore.size).toBe(2);
    const copied = backupStore.get("journal/u1/a.jpg");
    expect(copied.contentType).toBe("image/jpeg");
    expect(copied.cacheControl).toBe("max-age=31536000");
    expect(copied.metadata.original).toBe("y");
    expect(copied.metadata["withink-sha256"]).toHaveLength(64);
    // Originals are untouched.
    expect(sourceStore.get("journal/u1/a.jpg").body.toString()).toBe("image-a");
  });

  it("is idempotent: a second run skips everything", async () => {
    const sourceStore = seed();
    const backupStore = new Map();
    const run = () =>
      mirrorBuckets({
        source: makeClient(sourceStore),
        backup: makeClient(backupStore),
        sourceBucket: "primary",
        backupBucket: "backup",
        commands,
        listObjects: async () => [...sourceStore.keys()].map((key) => ({ key })),
      });
    await run();
    const second = await run();
    expect(second.totals).toMatchObject({ copied: 0, skipped: 2, failed: 0 });
  });

  it("detects a failed/incomplete copy via checksum + length", async () => {
    const sourceStore = seed();
    const backupStore = new Map();
    const result = await mirrorBuckets({
      source: makeClient(sourceStore),
      backup: makeClient(backupStore, { corruptPut: true }),
      sourceBucket: "primary",
      backupBucket: "backup",
      commands,
      listObjects: async () => [...sourceStore.keys()].map((key) => ({ key })),
    });
    expect(result.totals.failed).toBe(2);
    expect(result.totals.copied).toBe(0);
    expect(result.failures).toHaveLength(2);
  });

  it("writes nothing in dry-run mode", async () => {
    const sourceStore = seed();
    const backupStore = new Map();
    const result = await mirrorBuckets({
      source: makeClient(sourceStore),
      backup: makeClient(backupStore),
      sourceBucket: "primary",
      backupBucket: "backup",
      commands,
      dryRun: true,
      listObjects: async () => [...sourceStore.keys()].map((key) => ({ key })),
    });
    expect(result.totals.copied).toBe(2);
    expect(backupStore.size).toBe(0);
  });
});
