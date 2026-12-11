import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Journey 5 (offline half) — an offline edit is kept locally and survives a
 * reconnect; the diary is never replaced by a blank day while offline.
 */
test("offline edits are preserved locally and never become a blank day", async ({
  page,
  context,
}) => {
  await createEncryptedAccount(page, "offline");
  const date = daysAgoISO(2);

  await openEntry(page, date);
  const title = "Written through a storm";
  await writeEntry(page, { title, body: "The first line, written online." });
  await waitForSaved(page);

  // Go offline and keep writing.
  await context.setOffline(true);
  const editor = page.locator('[aria-label="Journal entry content"]');
  await editor.click();
  await page.keyboard.type(" More written with no network at all.");

  // The UI reports an offline / local-only save — not a silent failure.
  await expect(
    page.getByText(/Offline · will sync|Saved locally/).first(),
  ).toBeVisible({ timeout: 30_000 });
  // It must NOT present this as a fresh, empty page.
  await expect(page.locator("#diary-password")).toHaveCount(0);

  // Reconnect: the pending edit reaches the cloud and the local queue drains.
  // Assert the durable outcome rather than a transient "Saved" flash.
  await context.setOffline(false);
  await waitForCloudSynced(page, [date]);

  await page.reload();
  await unlockIfLocked(page);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title);
  await expect(editor).toContainText("no network at all");
});
