import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Journey 1 — a brand-new user writes their first entry with real client-side
 * AES-GCM encryption, confirms the save, reloads (losing the in-memory key),
 * unlocks with the Diary Password, and finds the words intact.
 */
test("first encrypted entry survives a reload and decrypts after unlock", async ({
  page,
}) => {
  await createEncryptedAccount(page, "first");

  // Browser-local today (the editor's own notion of the current page).
  const date = daysAgoISO(2);
  await openEntry(page, date);

  const title = "A small beginning";
  const body = "Today I began again, quietly, and the page held it.";
  await writeEntry(page, { title, body });
  await waitForSaved(page);

  // A hard reload erases the in-memory master key: the app must re-gate.
  await page.reload();
  const unlocked = await unlockIfLocked(page);
  expect(unlocked).toBe(true); // a keyless reload must ask for the password

  // The original entry decrypts correctly.
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title);
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText("Today I began again");

  // Word count is correct after initial load (not "0 words").
  const countLabel = await page
    .getByLabel(/Show writing statistics/)
    .getAttribute("aria-label");
  expect(countLabel).not.toMatch(/^0 words/);
});
