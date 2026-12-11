/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getRequestSession } from "@/lib/request-cache";
import {
  releaseStorageBytes,
  reserveStorageBytes,
} from "@/lib/storage-quota";

import { POST } from "./route";

// Mock everything the upload route touches around its quota decision.
vi.mock("@/lib/request-cache", () => ({
  getRequestSession: vi.fn(),
}));

vi.mock("@/server/rate-limit", () => ({
  rateLimit: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/config/env", () => ({
  env: { IS_PROD: false, R2_BUCKET_NAME: "test-bucket" },
}));

vi.mock("@/lib/media-url", () => ({
  mediaUrlForKey: (key: string) => `/api/media/${key}`,
}));

vi.mock("@/lib/storage-quota", () => ({
  reserveStorageBytes: vi.fn(),
  releaseStorageBytes: vi.fn(),
}));

const mockedGetEntitlements = vi.fn();

vi.mock("@/features/billing/services/entitlements-service", () => ({
  EntitlementsService: {
    getEntitlements: (...args: unknown[]) => mockedGetEntitlements(...args),
  },
}));

vi.mock("@/lib/r2", () => ({ r2: {} }));

vi.mock("@aws-sdk/client-s3", () => ({
  PutObjectCommand: class {
    input: Record<string, unknown>;

    constructor(input: Record<string, unknown>) {
      this.input = input;
    }
  },
}));

const mockedGetSignedUrl = vi.fn();

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: (...args: unknown[]) => mockedGetSignedUrl(...args),
}));

const FREE_LIMIT = 100 * 1024 * 1024;
const mockSession = { user: { id: "user-1" } };

function post(body: Record<string, unknown>) {
  // A real Request so the bounded body reader can consume the stream, matching
  // how the route runs in production.
  return POST(
    new Request("http://localhost/api/media/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }) as any,
  );
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    filename: "photo.jpg",
    contentType: "image/jpeg",
    size: 4 * 1024 * 1024,
    ...overrides,
  };
}

describe("media upload route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getRequestSession).mockResolvedValue(mockSession as any);
    mockedGetEntitlements.mockResolvedValue({ mediaStorageBytes: FREE_LIMIT });
    vi.mocked(reserveStorageBytes).mockResolvedValue({
      success: true,
      usedBytes: 4 * 1024 * 1024,
      limitBytes: FREE_LIMIT,
    });
    vi.mocked(releaseStorageBytes).mockResolvedValue(undefined);
    mockedGetSignedUrl.mockResolvedValue("https://signed.example/upload");
  });

  it("rejects journal photos past the plan quota with a structured 507", async () => {
    vi.mocked(reserveStorageBytes).mockResolvedValue({
      success: false,
      usedBytes: 98 * 1024 * 1024,
      limitBytes: FREE_LIMIT,
    });

    const res = await post(validBody());

    expect(res.status).toBe(507);
    const payload = await res.json();
    expect(payload.code).toBe("storage_quota_exceeded");
    expect(payload.limitBytes).toBe(FREE_LIMIT);
    expect(mockedGetSignedUrl).not.toHaveBeenCalled();
  });

  it("charges avatar uploads against the storage quota", async () => {
    const res = await post(validBody({ folder: "avatar" }));

    // Every user-writable folder counts; a non-journal folder must not be a
    // quota bypass.
    expect(res.status).toBe(200);
    expect(reserveStorageBytes).toHaveBeenCalledWith(
      "user-1",
      4 * 1024 * 1024,
      FREE_LIMIT,
    );
  });

  it("charges feedback attachments against the storage quota", async () => {
    const res = await post(validBody({ folder: "feedback" }));

    expect(res.status).toBe(200);
    expect(reserveStorageBytes).toHaveBeenCalled();
  });

  it("rejects a declared file larger than the per-file cap before reserving", async () => {
    const res = await post(validBody({ size: 5 * 1024 * 1024 + 1 }));

    expect(res.status).toBe(400);
    expect(reserveStorageBytes).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when the quota backend is unavailable", async () => {
    vi.mocked(reserveStorageBytes).mockRejectedValue(
      new Error("quota backend unavailable"),
    );

    const res = await post(validBody());

    expect(res.status).toBe(503);
    expect(mockedGetSignedUrl).not.toHaveBeenCalled();
  });

  it("binds the declared size into the presigned URL", async () => {
    const size = 3 * 1024 * 1024;
    const res = await post(validBody({ size }));

    expect(res.status).toBe(200);
    const [, command, options] = mockedGetSignedUrl.mock.calls[0]!;
    // The signed content-length is what stops a forged small declaration from
    // carrying a larger object past the quota: the provider compares the real
    // request length against this value.
    expect((command as any).input.ContentLength).toBe(size);
    expect((options as any).signableHeaders.has("content-length")).toBe(true);
  });

  it("releases the reservation when signing fails", async () => {
    mockedGetSignedUrl.mockRejectedValue(new Error("signing failed"));

    const res = await post(validBody());

    expect(res.status).toBe(500);
    expect(releaseStorageBytes).toHaveBeenCalledWith("user-1", 4 * 1024 * 1024);
  });
});
