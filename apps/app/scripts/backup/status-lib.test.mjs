// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  evaluateBackupStatus,
  formatBackupStatus,
  sanitizeRun,
} from "./status-lib.mjs";

const NOW = Date.parse("2026-12-02T12:00:00.000Z");
const iso = (minutesAgo) =>
  new Date(NOW - minutesAgo * 60_000).toISOString();

function run(overrides) {
  return {
    target: "database",
    provider: "atlas",
    status: "success",
    startedAt: iso(30),
    completedAt: iso(29),
    ...overrides,
  };
}

describe("sanitizeRun", () => {
  it("drops secrets and unknown fields", () => {
    const safe = sanitizeRun({
      ...run({}),
      connectionString: "mongodb+srv://user:pass@cluster",
      recoveryCode: "ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567",
      masterKey: "a".repeat(64),
      counts: { entries: 3 },
    });
    expect(safe).toEqual({
      target: "database",
      provider: "atlas",
      status: "success",
      startedAt: iso(30),
      completedAt: iso(29),
    });
    expect(JSON.stringify(safe)).not.toMatch(/mongodb|masterKey|recoveryCode/);
  });
});

describe("evaluateBackupStatus", () => {
  it("is healthy with recent successes for both targets", () => {
    const report = evaluateBackupStatus({
      now: NOW,
      rpoMinutes: 60,
      runs: [
        run({}),
        run({ target: "objects", provider: "r2" }),
      ],
    });
    expect(report.healthy).toBe(true);
    expect(report.targets.database.status).toBe("healthy");
    expect(report.targets.objects.status).toBe("healthy");
    expect(report.alerts).toEqual([]);
  });

  it("flags a stale backup older than the RPO", () => {
    const report = evaluateBackupStatus({
      now: NOW,
      rpoMinutes: 60,
      runs: [
        run({ completedAt: iso(120) }),
        run({ target: "objects", completedAt: iso(10) }),
      ],
    });
    expect(report.healthy).toBe(false);
    expect(report.targets.database.status).toBe("stale");
    expect(report.alerts.join(" ")).toMatch(/stale|120m old/);
  });

  it("flags a missing target and a newer failure", () => {
    const report = evaluateBackupStatus({
      now: NOW,
      runs: [
        run({ completedAt: iso(120) }),
        run({ status: "failure", completedAt: iso(5) }),
      ],
    });
    expect(report.targets.objects.status).toBe("missing");
    expect(report.alerts.join(" ")).toMatch(/objects: no successful backup/);
    expect(report.alerts.join(" ")).toMatch(/most recent run failed/);
  });

  it("flags a restore verification that is too old when required", () => {
    const report = evaluateBackupStatus({
      now: NOW,
      runs: [
        run({ restoreVerifiedAt: iso(60 * 24 * 40) }),
        run({ target: "objects" }),
      ],
      restoreMaxAgeMinutes: 60 * 24 * 14,
    });
    expect(report.healthy).toBe(false);
    expect(report.alerts.join(" ")).toMatch(/no restore verification/);
  });

  it("formats a report with no secret material", () => {
    const report = evaluateBackupStatus({
      now: NOW,
      runs: [run({}), run({ target: "objects", provider: "r2" })],
    });
    const text = formatBackupStatus(report);
    expect(text).toContain("database: HEALTHY");
    expect(text).toContain("No alerts.");
    expect(text).not.toMatch(/mongodb|secret|password/i);
  });
});
