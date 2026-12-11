import { randomUUID } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";

import { env } from "@/config/env";
import { mediaUrlForKey } from "@/lib/media-url";
import { r2 } from "@/lib/r2";
import { getRequestSession } from "@/lib/request-cache";
import {
  releaseStorageBytes,
  reserveStorageBytes,
} from "@/lib/storage-quota";
import { apiError } from "@/server/api-error";
import { logger } from "@/server/logger";
import { rateLimit } from "@/server/rate-limit";
import { BodyTooLargeError, readJsonBody } from "@/server/request-body";
import { EntitlementsService } from "@/features/billing/services/entitlements-service";

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/png",
  "image/gif",
] as const;
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB per file (safety bound, not a tier perk)

// Extensions are derived from the validated MIME type, never from the raw
// filename (attacker-controlled strings don't belong in object keys).
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
  "image/gif": "gif",
};

// Known destination folders only — arbitrary strings must not become key
// path segments under the user prefix.
const ALLOWED_FOLDERS = new Set(["journal", "feedback", "issue", "avatar"]);

const MAX_BODY_BYTES = 8 * 1024;

const uploadSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string().min(1),
  size: z.number().int().positive(),
  folder: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const session = await getRequestSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "Unauthorized");
    }

    // Rate limit presigns — each one authorizes a PUT into the bucket.
    const limit = await rateLimit(`upload:${session.user.id}`, {
      limit: 30,
      windowSeconds: 600,
    });
    if (!limit.success) {
      return apiError(
        "RATE_LIMITED",
        "Too many uploads. Please try again later.",
      );
    }

    let body: unknown;
    try {
      body = await readJsonBody(req, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return NextResponse.json(
          { error: "Payload too large" },
          { status: 413 },
        );
      }
      return NextResponse.json(
        { error: "Invalid payload parameters" },
        { status: 400 },
      );
    }
    const parsed = uploadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payload parameters" },
        { status: 400 },
      );
    }

    const { contentType, size, folder } = parsed.data;

    if (
      !ALLOWED_TYPES.includes(contentType as (typeof ALLOWED_TYPES)[number])
    ) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Only JPEG, JPG, WEBP, PNG, and GIF are allowed.",
        },
        { status: 400 },
      );
    }

    if (size > MAX_FILE_SIZE) {
      return NextResponse.json(
        { error: "File size exceeds limit (max 5MB)." },
        { status: 400 },
      );
    }

    if (folder && !ALLOWED_FOLDERS.has(folder)) {
      return NextResponse.json({ error: "Unknown folder" }, { status: 400 });
    }

    // Enforce the plan's storage quota server-side (the client-side bar is
    // display only). Every folder a user can write to counts: otherwise a
    // caller could switch `folder` to "avatar"/"feedback" and store unbounded
    // data outside the counter. The reservation is atomic, so parallel
    // presigns cannot each slip under the same stale usage reading. The
    // structured 507 payload lets the client open the upgrade dialog.
    try {
      const { mediaStorageBytes } = await EntitlementsService.getEntitlements(
        session.user.id,
      );
      const reservation = await reserveStorageBytes(
        session.user.id,
        size,
        mediaStorageBytes,
      );
      if (!reservation.success) {
        return NextResponse.json(
          {
            error: "Storage quota exceeded. Delete some files first.",
            code: "storage_quota_exceeded",
            limitBytes: reservation.limitBytes,
            usedBytes: reservation.usedBytes,
          },
          { status: 507 },
        );
      }
    } catch (e) {
      // Fail closed: if we cannot establish the user's real usage, do not
      // authorize another object write. A missing backend is an outage, not
      // a missing limit.
      logger.warn(
        "Could not verify storage quota before upload",
        undefined,
        e as Error,
      );
      return NextResponse.json(
        { error: "Storage is temporarily unavailable. Please try again." },
        { status: 503 },
      );
    }

    const isProduction = env.IS_PROD;
    const envPrefix = isProduction ? "" : "dev-";

    let category = "journal";
    if (folder === "issue" || folder === "feedback") {
      category = "system";
    } else if (folder === "avatar") {
      category = "avatars";
    }

    const ext = EXT_BY_TYPE[contentType] ?? "bin";
    const subPath = folder ? `${folder}/` : "";
    const key = `${envPrefix}${category}/${session.user.id}/${subPath}${randomUUID()}.${ext}`;

    const command = new PutObjectCommand({
      Bucket: env.R2_BUCKET_NAME,
      Key: key,
      ContentType: contentType,
      ContentLength: size,
    });

    // A tight window breaks on slow networks and on clients whose clock
    // drifts from the storage provider; the key is a random UUID scoped to
    // this user's prefix, so an hour is safe and matches common practice.
    //
    // `content-length` is signed so the storage provider rejects any PUT whose
    // actual byte count differs from the declared `size` we charged for. This
    // is what makes the client-declared size trustworthy: a forged small
    // declaration cannot carry a larger object past the quota.
    let presignedUrl: string;
    try {
      presignedUrl = await getSignedUrl(r2, command, {
        expiresIn: 3600,
        signableHeaders: new Set(["content-length"]),
      });
    } catch (error) {
      // The reservation will never become an object; return the bytes.
      await releaseStorageBytes(session.user.id, size);
      throw error;
    }
    // Private folders get a stable authenticated URL; only feedback/system
    // attachments remain on the public bucket (the owner reads those outside
    // the submitter's session).
    const publicUrl = mediaUrlForKey(key);

    return NextResponse.json({ presignedUrl, publicUrl });
  } catch (error) {
    logger.error(
      "Failed to generate media upload presigned URL",
      error as Error,
    );
    return NextResponse.json(
      { error: "An unexpected error occurred during URL signing." },
      { status: 500 },
    );
  }
}
