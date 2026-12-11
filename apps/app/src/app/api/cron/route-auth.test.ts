/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  env: {
    CRON_ENABLED: true,
    CRON_SECRET: "cron-secret-value" as string | null,
  },
}));

vi.mock("@/config/env", () => ({ env: h.env }));
vi.mock("@/server/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn() },
}));
vi.mock("@/features/journal/repositories/entry-repository", () => ({
  EntryRepository: { purgeTombstones: vi.fn().mockResolvedValue(3) },
}));
vi.mock("@/features/notifications/services/notification-scheduler", () => ({
  NotificationScheduler: { run: vi.fn().mockResolvedValue({ sent: 0 }) },
}));

import { GET as maintenance } from "./maintenance/route";
import { GET as notifications } from "./notifications/route";

function request(url: string, headers: Record<string, string> = {}): any {
  return new Request(url, { method: "GET", headers });
}

const ROUTES = [
  { name: "maintenance", handler: maintenance, path: "/api/cron/maintenance" },
  {
    name: "notifications",
    handler: notifications,
    path: "/api/cron/notifications",
  },
] as const;

describe.each(ROUTES)("$name cron route auth", ({ handler, path }) => {
  beforeEach(() => {
    h.env.CRON_ENABLED = true;
    h.env.CRON_SECRET = "cron-secret-value";
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    const res = await handler(request(`http://localhost${path}`));
    expect(res.status).toBe(401);
  });

  it("does not accept a query-string secret", async () => {
    const res = await handler(
      request(`http://localhost${path}?secret=cron-secret-value`),
    );
    expect(res.status).toBe(401);
  });

  it("rejects a wrong bearer token", async () => {
    const res = await handler(
      request(`http://localhost${path}`, {
        authorization: "Bearer wrong-secret",
      }),
    );
    expect(res.status).toBe(401);
  });

  it("accepts the bearer secret", async () => {
    const res = await handler(
      request(`http://localhost${path}`, {
        authorization: "Bearer cron-secret-value",
      }),
    );
    expect(res.status).toBe(200);
  });

  it("returns 503 when cron is disabled", async () => {
    h.env.CRON_ENABLED = false;
    const res = await handler(
      request(`http://localhost${path}`, {
        authorization: "Bearer cron-secret-value",
      }),
    );
    expect(res.status).toBe(503);
  });

  it("returns 503 when no secret is configured", async () => {
    h.env.CRON_SECRET = null;
    const res = await handler(
      request(`http://localhost${path}`, {
        authorization: "Bearer cron-secret-value",
      }),
    );
    expect(res.status).toBe(503);
  });
});
