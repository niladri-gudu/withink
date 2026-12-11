/**
 * Pure backup-health evaluation for monitoring and alerting.
 *
 * Input is a list of backup "runs" written by the operational tooling. The
 * evaluator deliberately whitelists fields so a run record can never carry a
 * secret, connection string, recovery code, or object body into a log, a status
 * page, or an alert payload.
 */

const RUN_WHITELIST = [
  "target",
  "provider",
  "status",
  "startedAt",
  "completedAt",
  "restoreVerifiedAt",
  "objectCount",
  "documentCount",
];

/** Keep only non-secret, machine-readable fields. */
export function sanitizeRun(run) {
  const safe = {};
  for (const field of RUN_WHITELIST) {
    if (run[field] !== undefined) safe[field] = run[field];
  }
  return safe;
}

function timeOf(run) {
  const value = run.completedAt ?? run.startedAt;
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : null;
}

function latest(runs, predicate = () => true) {
  return runs
    .filter(predicate)
    .sort((a, b) => (timeOf(b) ?? 0) - (timeOf(a) ?? 0))
    .at(0);
}

/**
 * @param {object} input
 * @param {Array<object>} input.runs
 * @param {number} input.now   Epoch ms.
 * @param {number} input.rpoMinutes
 * @param {number} input.rtoMinutes
 * @param {number} [input.restoreMaxAgeMinutes]  0 disables the check.
 */
export function evaluateBackupStatus({
  runs,
  now = Date.now(),
  rpoMinutes = 60,
  rtoMinutes = 240,
  restoreMaxAgeMinutes = 0,
}) {
  const safeRuns = runs.map(sanitizeRun);
  const targets = {};

  for (const target of ["database", "objects"]) {
    const successes = safeRuns.filter(
      (run) => run.target === target && run.status === "success",
    );
    const failures = safeRuns.filter(
      (run) => run.target === target && run.status === "failure",
    );
    const lastSuccess = latest(successes);
    const lastFailure = latest(failures);
    const lastSuccessAt = lastSuccess ? timeOf(lastSuccess) : null;
    const ageMinutes =
      lastSuccessAt === null ? null : Math.max(0, (now - lastSuccessAt) / 60_000);

    let status = "healthy";
    if (lastSuccessAt === null) status = "missing";
    else if (ageMinutes > rpoMinutes) status = "stale";

    const restoreRuns = successes.filter((run) => run.restoreVerifiedAt);
    const lastRestore = latest(restoreRuns);
    const lastRestoreAt = lastRestore ? Date.parse(lastRestore.restoreVerifiedAt) : null;
    const restoreAgeMinutes =
      lastRestoreAt === null ? null : Math.max(0, (now - lastRestoreAt) / 60_000);

    targets[target] = {
      status,
      lastSuccessAt:
        lastSuccessAt === null ? null : new Date(lastSuccessAt).toISOString(),
      ageMinutes: ageMinutes === null ? null : Math.round(ageMinutes),
      lastFailureAt: lastFailure
        ? new Date(timeOf(lastFailure)).toISOString()
        : null,
      provider: lastSuccess?.provider ?? null,
      lastRestoreVerifiedAt:
        lastRestoreAt === null ? null : new Date(lastRestoreAt).toISOString(),
      restoreAgeHours:
        restoreAgeMinutes === null ? null : Math.round(restoreAgeMinutes / 60),
    };
  }

  const alerts = [];
  for (const [target, info] of Object.entries(targets)) {
    if (info.status === "missing") {
      alerts.push(`${target}: no successful backup on record`);
    } else if (info.status === "stale") {
      alerts.push(
        `${target}: last successful backup is ${info.ageMinutes}m old (RPO ${rpoMinutes}m)`,
      );
    }
    if (
      info.lastFailureAt &&
      (!info.lastSuccessAt || info.lastFailureAt > info.lastSuccessAt)
    ) {
      alerts.push(`${target}: most recent run failed at ${info.lastFailureAt}`);
    }
    if (
      restoreMaxAgeMinutes > 0 &&
      (info.restoreAgeHours === null ||
        info.restoreAgeHours * 60 > restoreMaxAgeMinutes)
    ) {
      alerts.push(
        `${target}: no restore verification within ${restoreMaxAgeMinutes}m`,
      );
    }
  }

  return {
    generatedAt: new Date(now).toISOString(),
    rpoMinutes,
    rtoMinutes,
    healthy: alerts.length === 0,
    targets,
    alerts,
  };
}

/** Human-readable text; contains no run details beyond the whitelisted fields. */
export function formatBackupStatus(report) {
  const lines = [
    `Backup status @ ${report.generatedAt}`,
    `RPO ${report.rpoMinutes}m · RTO target ${report.rtoMinutes}m`,
  ];
  for (const [target, info] of Object.entries(report.targets)) {
    lines.push(
      `- ${target}: ${info.status.toUpperCase()} · last success ${
        info.lastSuccessAt ?? "never"
      }${info.ageMinutes !== null ? ` (${info.ageMinutes}m ago)` : ""} · provider ${
        info.provider ?? "unknown"
      } · last restore verification ${info.lastRestoreVerifiedAt ?? "never"}`,
    );
  }
  if (report.alerts.length > 0) {
    lines.push("", "Alerts:");
    for (const alert of report.alerts) lines.push(`- ${alert}`);
  } else {
    lines.push("", "No alerts.");
  }
  return lines.join("\n");
}
