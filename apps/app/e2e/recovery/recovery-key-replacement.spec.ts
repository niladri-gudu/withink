import { expect, test } from "@playwright/test";

import {
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  signInViaApi,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Phase 4A — recovery-key replacement lifecycle.
 *
 * Replacement must keep the SAME master key (entries stay decryptable), make
 * the new code work, and revoke the old code server-side. Secrets stay in
 * process memory only; artifacts are disabled for this file.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });
test.setTimeout(420_000);

const NEW_PASSWORD = "replacement-willow-stone";

test("replacing the recovery key keeps entries readable, activates the new key, and revokes the old one", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    const { email, recoveryKey: oldKey } =
      await createEncryptedAccountWithRecoveryKey(page, "replace-key");

    const date = daysAgoISO(2);
    const title = "Kept across key replacement";
    const body = "This synthetic entry must survive a new recovery wrap.";

    await openEntry(page, date);
    await writeEntry(page, { title, body });
    await waitForSaved(page);
    await waitForCloudSynced(page, [date]);

    // Create a replacement through the real Settings dialog.
    await page.goto("/settings");
    await unlockIfLocked(page, DIARY_PASSWORD);
    const replaceButton = page.getByRole("button", { name: "Replace key" });
    await expect(replaceButton).toBeVisible({ timeout: 90_000 });
    await replaceButton.click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Replace recovery key" }),
    ).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole("button", { name: "Create new key" }).click();

    const newCode = dialog.locator("code");
    await expect(newCode).toBeVisible({ timeout: 60_000 });
    const newKey = (await newCode.textContent())?.trim() ?? "";
    expect(newKey).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);
    expect(newKey).not.toBe(oldKey);

    await dialog.locator('label[for="zk-recovery-saved"]').click();
    await dialog.getByRole("button", { name: "Done" }).click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    // The master key is unchanged, so the existing entry still decrypts.
    await openEntry(page, date);
    await unlockIfLocked(page, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(title, {
      timeout: 150_000,
    });
    await expect(
      page.locator('[aria-label="Journal entry content"]'),
    ).toContainText(body);

    await context.close();

    // A fresh device: the OLD code must no longer reset the diary.
    const freshContext = await browser.newContext();
    const fresh = await freshContext.newPage();
    try {
      await signInViaApi(fresh, email);
      await fresh.goto("/");
      await expect(fresh.locator("#diary-password")).toBeVisible({
        timeout: 90_000,
      });
      await fresh
        .getByRole("button", { name: "Forgot your Diary Password?" })
        .click();
      await fresh.locator("#recovery-code").fill(oldKey);
      await fresh.locator("#recovery-new-password").fill(NEW_PASSWORD);
      await fresh.locator("#recovery-new-password-confirm").fill(NEW_PASSWORD);
      await fresh.getByRole("button", { name: "Reset Diary Password" }).click();
      await expect(
        fresh.getByText(/That recovery key didn't work/i),
      ).toBeVisible({ timeout: 60_000 });
      await expect(fresh.locator("#recovery-code")).toBeVisible();

      // The NEW code recovers the same master key.
      await fresh.locator("#recovery-code").fill(newKey);
      await fresh.getByRole("button", { name: "Reset Diary Password" }).click();
      await expect(fresh.locator("#recovery-code")).toBeHidden({
        timeout: 150_000,
      });

      await fresh.goto(`/entries/${date}`);
      expect(await unlockIfLocked(fresh, NEW_PASSWORD)).toBe(true);
      await expect(fresh.getByLabel("Journal entry title")).toHaveValue(title, {
        timeout: 150_000,
      });
      await expect(
        fresh.locator('[aria-label="Journal entry content"]'),
      ).toContainText(body);
    } finally {
      await freshContext.close().catch(() => {});
    }
  } finally {
    await context.close().catch(() => {});
  }
});
