import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  signIn,
  signUp,
  storageContains,
  uniqueEmail,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Batch 6 — the first-run journey in a real browser.
 *
 * Proves, through the shipped UI only:
 * - a brand-new account sees the privacy welcome exactly once, then the
 *   Diary Password setup;
 * - the displayed recovery key is a real key, can be copied, and is never
 *   persisted in browser storage;
 * - onboarding does not reappear on reload, and a returning account goes
 *   straight to the Diary Password unlock;
 * - the first entry can be written, saved, left, and read back.
 */
test.use({
  trace: "off",
  video: "off",
  screenshot: "off",
  // The journey asserts the real Copy action; headless Chromium denies
  // clipboard writes unless the context is granted the permission.
  permissions: ["clipboard-read", "clipboard-write"],
});
test.setTimeout(600_000);

test("a new account reaches its first saved entry and onboarding never repeats", async ({
  page,
}) => {
  const email = uniqueEmail("first-run");
  await signUp(page, email);
  await signIn(page, email);

  await expect(page.getByText("Your diary stays yours")).toBeVisible({
    timeout: 120_000,
  });
  await page.getByRole("button", { name: "Continue to set up" }).click();

  const password = page.locator("#zk-setup-pwd");
  await password.waitFor({ state: "visible", timeout: 120_000 });
  await password.fill(DIARY_PASSWORD);
  await page.locator("#zk-setup-pwd-conf").fill(DIARY_PASSWORD);

  // The password can be revealed before committing to it.
  await page.getByRole("button", { name: "Show" }).first().click();
  await expect(password).toHaveAttribute("type", "text");

  const codeEl = page.locator("#zk-recovery-code");
  await codeEl.waitFor({ state: "visible", timeout: 60_000 });
  const recoveryKey = (await codeEl.textContent())?.trim() ?? "";
  expect(recoveryKey).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);

  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByText("Recovery key copied.")).toBeVisible({
    timeout: 15_000,
  });
  // The plaintext key must never land in localStorage/sessionStorage/IDB.
  expect(await storageContains(page, recoveryKey)).toBe(false);

  await page.locator('label[for="zk-recovery-warning"]').click();
  await page.locator('label[for="zk-setup-warning"]').click();
  await page.getByRole("button", { name: "Create Diary Password" }).click();
  await expect(page.locator("#zk-setup-pwd")).toBeHidden({ timeout: 120_000 });

  // A reload is a return visit: no welcome, no setup, only the unlock gate.
  await page.reload();
  await expect(page.locator("#zk-setup-pwd")).toHaveCount(0);
  await expect(page.getByText("Your diary stays yours")).toHaveCount(0);

  const date = daysAgoISO(0);
  await openEntry(page, date);
  const title = "First page";
  await writeEntry(page, {
    title,
    body: "These are the first words I saved on this page.",
  });
  await waitForSaved(page);

  // Leave and come back: the saved entry is still there.
  await page.goto("/");
  await openEntry(page, date);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title, {
    timeout: 120_000,
  });
});

test("a returning account skips welcome and setup after signing back in", async ({
  page,
}) => {
  const { email } = await createEncryptedAccount(page, "returning");

  await page.locator("aside button[aria-haspopup='menu']").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 120_000 });

  await signIn(page, email);

  await expect(page.locator("#diary-password")).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByText("Your diary stays yours")).toHaveCount(0);
  await expect(page.locator("#zk-setup-pwd")).toHaveCount(0);
});
