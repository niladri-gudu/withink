import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  unlockIfLocked,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

const NEW_PASSWORD = "new-quiet-river-stone";

/**
 * Journey 2 — change the Diary Password, reload (cold boot), unlock with the
 * NEW password and decrypt the original entry; then prove the OLD password is
 * rejected. The master key and ciphertext never change — only the wrap.
 */
test("password rotation: new password unlocks after reload, old is rejected", async ({
  page,
}) => {
  await createEncryptedAccount(page, "rotate", DIARY_PASSWORD);
  const date = daysAgoISO(2);

  await openEntry(page, date);
  const title = "Rotating quietly";
  await writeEntry(page, {
    title,
    body: "These words survive the wrap change.",
  });
  await waitForSaved(page);

  // Change the Diary Password through Settings. A full navigation drops the
  // in-memory key, so re-unlock (with the current password) first.
  await page.goto("/settings");
  await unlockIfLocked(page);
  const changeBtn = page.getByRole("button", {
    name: "Change diary password",
  });
  await changeBtn.waitFor({ state: "visible", timeout: 60_000 });
  await changeBtn.click();
  await page.locator("#zk-current-password").fill(DIARY_PASSWORD);
  await page.locator("#zk-new-password").fill(NEW_PASSWORD);
  await page.locator("#zk-new-password-confirm").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Change Password" }).click();
  await expect(
    page.getByText("Diary Password updated successfully!"),
  ).toBeVisible({ timeout: 60_000 });

  // Cold boot: the key is gone; unlock with the NEW password.
  await page.goto(`/entries/${date}`);
  const unlocked = await unlockIfLocked(page, NEW_PASSWORD);
  expect(unlocked).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title);
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText("survive the wrap change");

  // Cold boot again: the OLD password must be rejected and stay locked.
  await page.goto(`/entries/${date}`);
  await expect(page.locator("#diary-password")).toBeVisible({
    timeout: 60_000,
  });
  await page.locator("#diary-password").fill(DIARY_PASSWORD);
  await page.getByRole("button", { name: "Unlock diary" }).click();
  await expect(page.getByText(/Incorrect Diary Password/i)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.locator("#diary-password")).toBeVisible();

  // And the NEW password still works afterwards.
  await page.locator("#diary-password").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Unlock diary" }).click();
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title);
});
