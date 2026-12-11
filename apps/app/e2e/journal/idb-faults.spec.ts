import { expect, test, type Page } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  readPendingSyncCount,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";
import {
  installIdbFaults,
  readIdbFaultDeletes,
  setIdbFaultsEnabled,
} from "../helpers/idb-faults";

/**
 * F-09/Batch 6.6 — IndexedDB failures in a real browser.
 *
 * These journeys patch the browser's IndexedDB prototypes before app scripts
 * run (see helpers/idb-faults). They prove the UI never turns a failed read
 * into an empty diary, never prunes or overwrites after a failed read, and
 * recovers once the database is readable again.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const DATE = daysAgoISO(1);
const TITLE = "A page kept through the fault";
const BODY = "This sentence must survive every injected database failure.";

async function countStore(page: Page, storeName: string): Promise<number> {
  return await page.evaluate(async (store) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("diary_cache");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      if (!db.objectStoreNames.contains(store)) return 0;
      return await new Promise<number>((resolve, reject) => {
        const transaction = db.transaction(store, "readonly");
        const count = transaction.objectStore(store).count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      });
    } finally {
      db.close();
    }
  }, storeName);
}

async function createSyncedEntry(
  page: Page,
  title = TITLE,
  body = BODY,
): Promise<void> {
  await openEntry(page, DATE);
  await writeEntry(page, { title, body });
  await waitForSaved(page);
  await waitForCloudSynced(page, [DATE]);
}

test("a failed metadata read is recovery, never an empty diary, and retries", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-read-fault");
  await createSyncedEntry(page);

  const metadataBefore = await countStore(page, "metadata_cache");
  const documentsBefore = await countStore(page, "document_cache");
  const queueBefore = await countStore(page, "sync_queue");
  expect(metadataBefore).toBeGreaterThan(0);

  await installIdbFaults(page, { readStores: ["metadata_cache"] });
  await page.goto("/entries");
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);

  const alert = page.getByRole("alert").filter({
    hasText: "Your archive couldn't be opened",
  });
  await expect(alert).toBeVisible({ timeout: 120_000 });
  await expect(alert).toContainText("Nothing has been deleted");
  await expect(page.getByText("The first page")).toHaveCount(0);

  // Failed reading is not permission to delete: every store is untouched.
  expect(await countStore(page, "metadata_cache")).toBe(metadataBefore);
  expect(await countStore(page, "document_cache")).toBe(documentsBefore);
  expect(await countStore(page, "sync_queue")).toBe(queueBefore);
  expect(await readIdbFaultDeletes(page)).toEqual([]);

  // Recovery without a reload: the database becomes readable again.
  await setIdbFaultsEnabled(page, false);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(TITLE).first()).toBeVisible({
    timeout: 90_000,
  });
  expect(await countStore(page, "metadata_cache")).toBe(metadataBefore);
});

test("an unreadable sync index aborts the pull without pruning local entries", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-index-fault");
  await createSyncedEntry(page);

  const metadataBefore = await countStore(page, "metadata_cache");
  const documentsBefore = await countStore(page, "document_cache");
  const queueBefore = await countStore(page, "sync_queue");

  await installIdbFaults(page, { readStores: ["sync_index"] });
  await page.goto("/entries");
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);

  // Give the background pull (unlock + entries-page sync) time to run.
  await page.waitForTimeout(8_000);

  // The readable metadata still renders, and nothing was pruned.
  await expect(page.getByText(TITLE).first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("The first page")).toHaveCount(0);
  expect(await countStore(page, "metadata_cache")).toBe(metadataBefore);
  expect(await countStore(page, "document_cache")).toBe(documentsBefore);
  expect(await countStore(page, "sync_queue")).toBe(queueBefore);
  expect(await readIdbFaultDeletes(page)).toEqual([]);
});

test("an unreadable sync queue never claims the edit is synced", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-queue-fault");
  await openEntry(page, DATE);
  await page
    .locator('[aria-label="Journal entry content"]')
    .waitFor({ state: "visible", timeout: 90_000 });

  await installIdbFaults(page, { readStores: ["sync_queue"] });
  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await page
    .locator('[aria-label="Journal entry content"]')
    .waitFor({ state: "visible", timeout: 120_000 });

  await writeEntry(page, { title: TITLE, body: BODY });

  // The visible readout intentionally dims after it settles, but the polite
  // status announcement remains. The queue is unreadable, so that announcement
  // must stay "waiting to sync" — never "synced".
  const pendingAnnouncement = page
    .getByRole("status")
    .filter({ hasText: /waiting to sync to the cloud/i });
  await expect(pendingAnnouncement.first()).toBeAttached({
    timeout: 90_000,
  });

  await page.waitForTimeout(8_000);
  // The readout may rest (and drop its announcement) after settling, but with
  // the queue unreadable no status may claim the page reached the cloud.
  await expect(
    page.getByRole("status").filter({ hasText: /, synced/ }),
  ).toHaveCount(0);
  expect(await countStore(page, "sync_queue")).toBe(1);
  expect(await countStore(page, "metadata_cache")).toBe(1);
  expect(await readIdbFaultDeletes(page)).toEqual([]);

  // Once the queue is readable again a later edit drains it.
  await setIdbFaultsEnabled(page, false);
  const editor = page.locator('[aria-label="Journal entry content"]');
  await editor.click();
  await page.keyboard.type(" Retry now.");
  await expect
    .poll(() => readPendingSyncCount(page), { timeout: 120_000 })
    .toBe(0);
});

test("a failed local write keeps the previous encrypted version", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-write-fault");
  await createSyncedEntry(page, "Original title", "The original body.");

  await installIdbFaults(page, { writeStores: ["document_cache"] });
  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(
    "Original title",
    { timeout: 120_000 },
  );

  const title = page.getByLabel("Journal entry title");
  await title.fill("Replacement title");
  await expect(
    page
      .getByText(/Save failed/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible({ timeout: 90_000 });

  // The atomic write failed, so neither the document nor the queue advanced.
  expect(await countStore(page, "metadata_cache")).toBe(1);
  expect(await countStore(page, "sync_queue")).toBe(0);

  // A reload under the same fault must show the previous version, not a
  // silently truncated or empty one.
  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(
    "Original title",
    { timeout: 120_000 },
  );
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText("The original body.");
  expect(await readIdbFaultDeletes(page)).toEqual([]);

  // Recovery: with the store writable again, a new edit persists.
  await setIdbFaultsEnabled(page, false);
  await title.fill("After recovery");
  await waitForSaved(page);
  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(
    "After recovery",
    { timeout: 120_000 },
  );
});

test("an aborted transaction preserves the prior entry", async ({ page }) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-abort-fault");
  await createSyncedEntry(page, "Abort baseline", "The baseline body.");

  await installIdbFaults(page, { abortWriteStores: ["metadata_cache"] });
  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(
    "Abort baseline",
    { timeout: 120_000 },
  );

  await page.getByLabel("Journal entry title").fill("Aborted change");
  await expect(
    page
      .getByText(/Save failed/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible({ timeout: 90_000 });
  expect(await countStore(page, "metadata_cache")).toBe(1);
  expect(await countStore(page, "sync_queue")).toBe(0);

  await page.reload();
  await unlockIfLocked(page, DIARY_PASSWORD, 120_000);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(
    "Abort baseline",
    { timeout: 120_000 },
  );
});

test("a failed database open offers recovery and succeeds once available", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "idb-open-fault");
  await createSyncedEntry(page);

  await installIdbFaults(page, { failOpen: true });
  await page.goto("/entries");
  await unlockIfLocked(page, DIARY_PASSWORD, 60_000);

  const alert = page.getByRole("alert").filter({
    hasText: "Your archive couldn't be opened",
  });
  await expect(alert).toBeVisible({ timeout: 120_000 });
  await expect(alert).toContainText("Nothing has been deleted");
  await expect(page.getByText("The first page")).toHaveCount(0);

  // The DB open is retried on the next operation; no reload is needed.
  await setIdbFaultsEnabled(page, false);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(TITLE).first()).toBeVisible({
    timeout: 120_000,
  });
  expect(await readIdbFaultDeletes(page)).toEqual([]);
});
