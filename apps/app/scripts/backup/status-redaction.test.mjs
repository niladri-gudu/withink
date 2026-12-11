// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  evaluateBackupStatus,
  formatBackupStatus,
  sanitizeRun,
} from "./status-lib.mjs";

/**
 * Representative synthetic secrets that must NEVER reach a status page, log or
 * alert. The strict field whitelist in status-lib.mjs is the last line of
 * defence, so inject them into non-whitelisted fields.
 */
const SECRETS = {
  journal: "My innermost private journal words",
  masterKey: "MASTERKEY-0123456789abcdef",
  recoveryKey: "RECOVERY-ABCDEFG23456789",
  password: "correct horse battery staple",
  signedUrl: "https://bucket.r2.example/obj?X-Amz-Signature=deadbeef1234",
  mongoUri: "mongodb+srv://app:SUPERSECRET@cluster0.example.net/withink_prod",
  dbPassword: "SUPERSECRET",
};

function contaminatedRun(overrides = {}) {
  return {
    target: "database",
    provider: "atlas",
    status: "success",
    startedAt: "2026-12-02T10:00:00.000Z",
    completedAt: "2026-12-02T10:30:00.000Z",
    objectCount: 10,
    documentCount: 99,
    // Everything below must be stripped:
    ...SECRETS,
    ...overrides,
  };
}

describe("monitoring redaction (strict field whitelist)", () => {
  it("sanitizeRun keeps only whitelisted fields", () => {
    const safe = sanitizeRun(contaminatedRun());
    expect(Object.keys(safe).sort()).toEqual(
      [
        "target",
        "provider",
        "status",
        "startedAt",
        "completedAt",
        "objectCount",
        "documentCount",
      ].sort(),
    );
  });

  it("sanitizeRun output contains none of the synthetic secrets", () => {
    const serialized = JSON.stringify(sanitizeRun(contaminatedRun()));
    for (const secret of Object.values(SECRETS)) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("the evaluated report and formatted text contain no secrets", () => {
    const report = evaluateBackupStatus({
      runs: [
        contaminatedRun(),
        contaminatedRun({
          target: "objects",
          status: "failure",
          restoreVerifiedAt: "2026-12-01T00:00:00.000Z",
        }),
      ],
      now: Date.parse("2026-12-02T11:00:00.000Z"),
      rpoMinutes: 60,
      restoreMaxAgeMinutes: 60,
    });
    const serialized = `${JSON.stringify(report)}\n${formatBackupStatus(report)}`;
    for (const secret of Object.values(SECRETS)) {
      expect(serialized).not.toContain(secret);
    }
  });
});
