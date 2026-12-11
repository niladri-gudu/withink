import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { expect, test } from "@playwright/test";

import {
  ACCOUNT_PASSWORD,
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  DIARY_PASSWORD,
  expectNoLocalEncryptionProfile,
  openEntry,
  pullCiphertextFingerprints,
  pullServerEntries,
  selectMood,
  signInViaApi,
  storageContains,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";
import {
  collectionCounts,
  dropHarnessDatabase,
  E2E_DB_NAME,
  entriesIndexNames,
  readActiveAccountId,
} from "../helpers/db";

/**
 * Phase 4C — end-to-end encrypted disaster-recovery drill.
 *
 * This is the primary acceptance journey. It uses the REAL client-side
 * encryption, the REAL server actions, the REAL isolated MongoDB, and a REAL
 * `mongodump` / `mongorestore` round trip. It:
 *
 *   1.  Creates a real encrypted account and captures its one-time Recovery Key.
 *   2.  Writes several encrypted entries and syncs them to the backend.
 *   3.  Records ciphertext fingerprints, DB counts and index names.
 *   4.  Backs up the database with `mongodump` and scans the archive for any
 *       plaintext canary (must be absent).
 *   5.  Simulates catastrophic loss by dropping the database.
 *   6.  Restores with `mongorestore` and verifies counts + indexes.
 *   7.  Destroys the original browser context (total device loss).
 *   8.  Starts a fresh browser, signs in, and recovers with the Recovery Key
 *       and a NEW Diary Password through the real UI.
 *   9.  Decrypts every entry and proves the ciphertext fingerprints are
 *       byte-for-byte unchanged; reload + new password works; old rejected.
 *
 * Destructive by design (it drops the harness database). It is SKIPPED unless
 * DR_DRILL=1 so the default Chromium suite is unchanged. Run it alone:
 *
 *   DR_DRILL=1 pnpm --filter @withink/app exec playwright test e2e/dr
 *
 * Scope note: this drill restores the database. Journal image BLOBS live in
 * object storage; the object side is exercised by scripts/backup/r2-verify.mjs
 * and cross-checked by scripts/backup/consistency-check.mjs. The E2E harness
 * has no real R2 bucket, so this drill does not upload images.
 */

test.use({ trace: "off", video: "off", screenshot: "off" });
test.skip(
  process.env.DR_DRILL !== "1",
  "Destructive disaster-recovery drill — set DR_DRILL=1 and run e2e/dr alone.",
);

const NEW_DIARY_PASSWORD = "restored-after-disaster";
const CONTAINER = process.env.E2E_MONGO_CONTAINER || "withink-e2e-mongo";
const MONGO_PORT = process.env.E2E_MONGO_PORT || "27018";
const ACCOUNT_COLLECTIONS = [
  "user",
  "session",
  "account",
  "clientencryptionsettings",
  "locksettings",
  "entries",
];

interface SyntheticEntry {
  date: string;
  title: string;
  marker: string;
  mood: "Quiet" | "Even" | "Radiant";
  moodValue: number;
}

const ENTRIES: SyntheticEntry[] = [
  {
    date: daysAgoISO(1),
    title: "A note before the storm",
    marker: "the first surviving canary",
    mood: "Quiet",
    moodValue: 2,
  },
  {
    date: daysAgoISO(4),
    title: "The evening the lights went out",
    marker: "the second surviving canary",
    mood: "Even",
    moodValue: 3,
  },
  {
    date: daysAgoISO(9),
    title: "Pages written on the far side",
    marker: "the third surviving canary",
    mood: "Radiant",
    moodValue: 5,
  },
];
const DATES = ENTRIES.map((entry) => entry.date);

function docker(args: string[]): string {
  const result = spawnSync("docker", args, { encoding: "utf8" });
  if (result.error) {
    throw new Error(`docker is not available: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(
      `docker ${args.join(" ")} failed:\n${result.stderr || result.stdout}`,
    );
  }
  return result.stdout;
}

function toDockerPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function dumpDatabase(hostArchive: string): void {
  const inside = "/tmp/p4c-dr-backup.gz";
  docker([
    "exec",
    CONTAINER,
    "mongodump",
    "--host",
    "127.0.0.1",
    "--port",
    MONGO_PORT,
    "--db",
    E2E_DB_NAME,
    `--archive=${inside}`,
    "--gzip",
  ]);
  docker(["cp", `${CONTAINER}:${inside}`, toDockerPath(hostArchive)]);
}

function restoreDatabase(hostArchive: string): void {
  const inside = "/tmp/p4c-dr-restore.gz";
  docker(["cp", toDockerPath(hostArchive), `${CONTAINER}:${inside}`]);
  docker([
    "exec",
    CONTAINER,
    "mongorestore",
    "--host",
    "127.0.0.1",
    "--port",
    MONGO_PORT,
    `--archive=${inside}`,
    "--gzip",
    `--nsInclude=${E2E_DB_NAME}.*`,
  ]);
}

function archiveContains(archivePath: string, needle: string): boolean {
  const raw = zlib.gunzipSync(fs.readFileSync(archivePath));
  return raw.includes(Buffer.from(needle, "utf8"));
}

test("encrypted journal survives database loss and restores via Recovery Key", async ({
  browser,
}) => {
  test.setTimeout(600_000);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "withink-p4c-dr-"));
  const archivePath = path.join(tmpDir, "backup.gz");

  const originalContext = await browser.newContext();
  let freshContext: Awaited<ReturnType<typeof browser.newContext>> | null =
    null;

  try {
    // ------------------------------------------------------------- device A
    const page = await originalContext.newPage();
    const { email, recoveryKey } = await createEncryptedAccountWithRecoveryKey(
      page,
      "drdrill",
    );
    expect(recoveryKey).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);
    expect(await storageContains(page, recoveryKey)).toBe(false);

    for (const entry of ENTRIES) {
      await openEntry(page, entry.date);
      await page
        .locator('[aria-label="Journal entry content"]')
        .waitFor({ state: "visible", timeout: 90_000 });
      await selectMood(page, entry.mood);
      await writeEntry(page, { title: entry.title, body: entry.marker });
      await waitForSaved(page);
      await waitForCloudSynced(page, [entry.date]);
    }
    await waitForCloudSynced(page, DATES);

    // Server holds ciphertext only; no plaintext in browser storage.
    const serverEntries = await pullServerEntries(page, DATES);
    expect(serverEntries).toHaveLength(ENTRIES.length);
    const serverByDate = new Map(
      serverEntries.map((entry) => [entry.date, entry]),
    );
    for (const expected of ENTRIES) {
      const stored = serverByDate.get(expected.date);
      expect(stored, `server entry ${expected.date}`).toBeTruthy();
      expect(stored!.title).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/i);
      expect(stored!.contentText).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/i);
      expect(stored!.title).not.toContain(expected.title);
      expect(stored!.contentText).not.toContain(expected.marker);
      expect(await storageContains(page, expected.marker)).toBe(false);
    }

    const fingerprintsBefore = await pullCiphertextFingerprints(page, DATES);
    const accountId = await readActiveAccountId(page);
    expect(accountId, "active account id").toBeTruthy();

    const baseline = await collectionCounts(ACCOUNT_COLLECTIONS);
    const baselineIndexes = await entriesIndexNames();
    expect(baseline.entries).toBe(ENTRIES.length);

    // --------------------------------------------------------- backup (T0)
    dumpDatabase(archivePath);
    expect(fs.statSync(archivePath).size).toBeGreaterThan(0);
    for (const entry of ENTRIES) {
      expect(
        archiveContains(archivePath, entry.marker),
        `archive must not contain plaintext: ${entry.title}`,
      ).toBe(false);
    }

    // ----------------------------------------------- catastrophic data loss
    // Close the only browser before dropping so no background sync recreates
    // collections during the simulated outage.
    await originalContext.close();
    await dropHarnessDatabase();
    const empty = await collectionCounts(ACCOUNT_COLLECTIONS);
    for (const [collection, count] of Object.entries(empty)) {
      expect(count, `${collection} must be empty after loss`).toBe(0);
    }

    // ------------------------------------------------------------ restore
    restoreDatabase(archivePath);
    const restored = await collectionCounts(ACCOUNT_COLLECTIONS);
    for (const collection of ACCOUNT_COLLECTIONS) {
      expect(restored[collection], `${collection} restored count`).toBe(
        baseline[collection],
      );
    }
    expect(await entriesIndexNames()).toEqual(baselineIndexes);

    // ------------------------------------------------------ fresh device B
    freshContext = await browser.newContext();
    const fresh = await freshContext.newPage();
    await fresh.goto("/login");
    await expectNoLocalEncryptionProfile(fresh);
    await signInViaApi(fresh, email, ACCOUNT_PASSWORD);
    await expectNoLocalEncryptionProfile(fresh);

    await fresh.goto("/");
    const passwordGate = fresh.locator("#diary-password");
    await expect(passwordGate).toBeVisible({ timeout: 90_000 });

    await fresh
      .getByRole("button", { name: "Forgot your Diary Password?" })
      .click();
    const codeInput = fresh.locator("#recovery-code");
    await codeInput.waitFor({ state: "visible", timeout: 30_000 });
    await codeInput.fill(recoveryKey);
    await fresh.locator("#recovery-new-password").fill(NEW_DIARY_PASSWORD);
    await fresh
      .locator("#recovery-new-password-confirm")
      .fill(NEW_DIARY_PASSWORD);
    await fresh.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(codeInput).toBeHidden({ timeout: 150_000 });

    // --------------------------------------------- decrypt the restored data
    let lastTitle = "";
    for (const entry of ENTRIES) {
      expect(await openEntry(fresh, entry.date, NEW_DIARY_PASSWORD)).toBe(true);
      await expect(fresh.getByLabel("Journal entry title")).toHaveValue(
        entry.title,
        { timeout: 150_000 },
      );
      await expect(
        fresh.locator('[aria-label="Journal entry content"]'),
      ).toContainText(entry.marker, { timeout: 90_000 });
      await expect(
        fresh
          .getByRole("radiogroup", { name: "Select mood" })
          .getByRole("radio", { name: entry.mood, exact: true }),
      ).toHaveAttribute("aria-checked", "true");
      expect(await storageContains(fresh, entry.marker)).toBe(false);
      lastTitle = entry.title;
    }

    // Ciphertext unchanged by the backup/restore or the recovery.
    expect(await pullCiphertextFingerprints(fresh, DATES)).toEqual(
      fingerprintsBefore,
    );

    // ------------------------------- reload + new password, old rejected
    await fresh.reload();
    expect(await unlockIfLocked(fresh, NEW_DIARY_PASSWORD)).toBe(true);
    // The loop finished on the last entry, so the reloaded editor must show it.
    await expect(fresh.getByLabel("Journal entry title")).toHaveValue(
      lastTitle,
      { timeout: 150_000 },
    );

    await fresh.goto(`/entries/${ENTRIES[0]!.date}`);
    await expect(passwordGate).toBeVisible({ timeout: 90_000 });
    await passwordGate.fill(DIARY_PASSWORD);
    await fresh.getByRole("button", { name: "Unlock diary" }).click();
    await expect(fresh.getByText(/Incorrect Diary Password/i)).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await freshContext?.close().catch(() => {});
    await originalContext.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
