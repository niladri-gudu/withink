import { createHash } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { MongoClient, type Db } from "mongodb";

import {
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  openEntry,
  signInViaApi,
  unlockIfLocked,
  writeEntryAndAwaitCloud,
} from "../helpers/app";

/**
 * Phase 4A — missing/corrupted recovery metadata.
 *
 * These journeys inject damage directly into the ISOLATED E2E database so the
 * client sees a real missing or corrupt recovery wrap. The helper hard-refuses
 * anything that is not the local Playwright Mongo, so production can never be
 * touched. Entry ciphertext fingerprints are compared before and after to
 * prove a failed recovery overwrites nothing.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });
test.setTimeout(480_000);

const NEW_PASSWORD = "metadata-willow-stone";
const MONGO_URI =
  process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27018/?replicaSet=rs0";
const DB_NAME = process.env.E2E_DB_NAME || "withink_dev";

function assertIsolatedDatabase(): void {
  if (
    !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(MONGO_URI) ||
    DB_NAME !== "withink_dev"
  ) {
    throw new Error(
      "Refusing to mutate recovery metadata outside the isolated E2E database",
    );
  }
}

async function withDb<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  assertIsolatedDatabase();
  const client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5_000,
  });
  await client.connect();
  try {
    return await fn(client.db(DB_NAME));
  } finally {
    await client.close();
  }
}

interface RecoverySettings {
  userId: string;
  recoveryCiphertext: string;
  recoverySalt: string;
  recoveryCodeHash: string;
  verificationCiphertext: string;
}

async function readSettings(email: string): Promise<RecoverySettings> {
  return await withDb(async (db) => {
    const user = await db.collection("user").findOne({ email });
    if (!user) throw new Error("E2E account not found");
    const userId = String(user._id);
    const settings = await db
      .collection("clientencryptionsettings")
      .findOne({ userId });
    if (!settings) throw new Error("E2E encryption settings not found");
    return {
      userId,
      recoveryCiphertext: settings.recoveryCiphertext ?? "",
      recoverySalt: settings.recoverySalt ?? "",
      recoveryCodeHash: settings.recoveryCodeHash ?? "",
      verificationCiphertext: settings.verificationCiphertext ?? "",
    };
  });
}

async function writeRecovery(
  userId: string,
  patch: Partial<
    Pick<
      RecoverySettings,
      "recoveryCiphertext" | "recoverySalt" | "recoveryCodeHash"
    >
  >,
): Promise<void> {
  await withDb(async (db) => {
    const result = await db
      .collection("clientencryptionsettings")
      .updateOne({ userId }, { $set: patch });
    if (result.matchedCount !== 1) {
      throw new Error("E2E encryption settings were not updated");
    }
  });
}

function hashEntry(entry: Record<string, unknown>): string {
  return createHash("sha256")
    .update(
      [
        entry.title,
        entry.contentHtml,
        entry.contentText,
        typeof entry.contentJson === "string"
          ? entry.contentJson
          : JSON.stringify(entry.contentJson ?? {}),
      ].join(" "),
    )
    .digest("hex");
}

async function entryFingerprints(
  userId: string,
): Promise<Array<{ date: string; hash: string }>> {
  return await withDb(async (db) => {
    const entries = await db.collection("entries").find({ userId }).toArray();
    return entries
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((entry) => ({
        date: String(entry.date),
        hash: hashEntry(entry),
      }));
  });
}

async function seedAccount(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const { email, recoveryKey } = await createEncryptedAccountWithRecoveryKey(
    page,
    prefix,
  );
  const date = daysAgoISO(2);
  const title = "Metadata damage anchor";
  const body =
    "This synthetic entry must never be rewritten by a failed recovery.";

  await openEntry(page, date);
  // Wait for the POST-TYPING server write, not just the first push: the title
  // fill schedules an earlier save that can satisfy `waitForCloudSynced` while
  // the body is still only local. Same race D1 fixed in the sibling recovery
  // specs; assertions here are unchanged.
  await writeEntryAndAwaitCloud(page, { date, title, body });

  const settings = await readSettings(email);
  const fingerprints = await entryFingerprints(settings.userId);
  await context.close();

  return { email, recoveryKey, date, title, body, settings, fingerprints };
}

async function openRecovery(page: Page) {
  await expect(page.locator("#diary-password")).toBeVisible({
    timeout: 90_000,
  });
  await page
    .getByRole("button", { name: "Forgot your Diary Password?" })
    .click();
  await expect(page.locator("#recovery-code")).toBeVisible({
    timeout: 30_000,
  });
}

async function fillRecovery(page: Page, recoveryKey: string) {
  await page.locator("#recovery-code").fill(recoveryKey);
  await page.locator("#recovery-new-password").fill(NEW_PASSWORD);
  await page.locator("#recovery-new-password-confirm").fill(NEW_PASSWORD);
}

async function expectEntryDecrypts(
  page: Page,
  date: string,
  title: string,
  body: string,
) {
  await page.goto(`/entries/${date}`);
  expect(await unlockIfLocked(page, NEW_PASSWORD)).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title, {
    timeout: 150_000,
  });
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText(body, { timeout: 90_000 });
}

test("missing recovery ciphertext disables recovery without touching entries", async ({
  browser,
}) => {
  const seed = await seedAccount(browser, "meta-missing");
  const damaged = {
    recoveryCiphertext: "",
    recoverySalt: "",
    recoveryCodeHash: "",
  };
  await writeRecovery(seed.settings.userId, damaged);

  const context = await browser.newContext();
  let page = await context.newPage();
  try {
    await signInViaApi(page, seed.email);
    await page.goto("/");
    await openRecovery(page);

    // Loading and opening recovery must not silently replace the wrap.
    const afterLoad = await readSettings(seed.email);
    expect(afterLoad.recoveryCiphertext).toBe("");

    await expect(
      page.getByText(
        "This diary has no recovery key on file, so a forgotten Diary Password cannot be reset.",
      ),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("button", { name: "Reset Diary Password" }),
    ).toBeDisabled();
    // Still locked: no master key was restored.
    await expect(page.locator("#recovery-code")).toBeVisible();
  } finally {
    await context.close().catch(() => {});
  }

  // Restore the wrap and prove the original code recovers the unchanged data.
  await writeRecovery(seed.settings.userId, {
    recoveryCiphertext: seed.settings.recoveryCiphertext,
    recoverySalt: seed.settings.recoverySalt,
    recoveryCodeHash: seed.settings.recoveryCodeHash,
  });

  const freshContext = await browser.newContext();
  page = await freshContext.newPage();
  try {
    await signInViaApi(page, seed.email);
    await page.goto("/");
    await openRecovery(page);
    await fillRecovery(page, seed.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, seed.date, seed.title, seed.body);
  } finally {
    await freshContext.close().catch(() => {});
  }

  expect(await entryFingerprints(seed.settings.userId)).toEqual(
    seed.fingerprints,
  );
});

test("corrupted recovery ciphertext fails safely and never overwrites data", async ({
  browser,
}) => {
  const seed = await seedAccount(browser, "meta-corrupt");
  // Valid `iv:ciphertext` shape, random bytes: AES-GCM authentication fails.
  const corrupted = "00".repeat(12) + ":" + "11".repeat(32);
  await writeRecovery(seed.settings.userId, {
    recoveryCiphertext: corrupted,
  });

  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await signInViaApi(page, seed.email);
    await page.goto("/");
    await openRecovery(page);
    await fillRecovery(page, seed.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();

    await expect(page.getByText(/That recovery key didn't work/i)).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("#recovery-code")).toBeVisible();

    // Nothing was overwritten: entries and the password wrap are unchanged.
    const afterAttempt = await readSettings(seed.email);
    expect(afterAttempt.recoveryCiphertext).toBe(corrupted);
    expect(afterAttempt.verificationCiphertext).toBe(
      seed.settings.verificationCiphertext,
    );
    expect(await entryFingerprints(seed.settings.userId)).toEqual(
      seed.fingerprints,
    );
  } finally {
    await context.close().catch(() => {});
  }

  // Repair the wrap; the same key now recovers the same master key.
  await writeRecovery(seed.settings.userId, {
    recoveryCiphertext: seed.settings.recoveryCiphertext,
  });

  const freshContext = await browser.newContext();
  try {
    const page = await freshContext.newPage();
    await signInViaApi(page, seed.email);
    await page.goto("/");
    await openRecovery(page);
    await fillRecovery(page, seed.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, seed.date, seed.title, seed.body);
  } finally {
    await freshContext.close().catch(() => {});
  }

  expect(await entryFingerprints(seed.settings.userId)).toEqual(
    seed.fingerprints,
  );
});
