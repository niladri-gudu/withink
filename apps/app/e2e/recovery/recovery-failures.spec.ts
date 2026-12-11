import { expect, test, type Browser, type Page } from "@playwright/test";

import {
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  signInViaApi,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Phase 4A — recovery failure modes.
 *
 * Every scenario uses the real recovery UI and real client-side crypto. The
 * recovery key is kept in-process only; trace/video/screenshots are disabled
 * for this file so nothing sensitive can land in artifacts.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });
test.setTimeout(420_000);

const NEW_PASSWORD = "recovered-failure-stone";
const RECOVERY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function flipLastCharacter(key: string): string {
  const last = key.slice(-1);
  const next =
    RECOVERY_ALPHABET[(RECOVERY_ALPHABET.indexOf(last) + 1) % 32] ?? "A";
  return key.slice(0, -1) + next;
}

async function seedEntry(browser: Browser, prefix: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const { email, recoveryKey } = await createEncryptedAccountWithRecoveryKey(
    page,
    prefix,
  );
  const date = daysAgoISO(2);
  const title = "Failure-path anchor entry";
  const body = "The synthetic anchor phrase survives every rejected attempt.";

  await openEntry(page, date);
  await writeEntry(page, { title, body });
  await waitForSaved(page);
  await waitForCloudSynced(page, [date]);
  await context.close();

  return { email, recoveryKey, date, title, body };
}

async function freshLockedSession(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signInViaApi(page, email);
  await page.goto("/");
  await expect(page.locator("#diary-password")).toBeVisible({
    timeout: 90_000,
  });
  return { context, page };
}

async function openRecovery(page: Page): Promise<void> {
  await page
    .getByRole("button", { name: "Forgot your Diary Password?" })
    .click();
  await expect(page.locator("#recovery-code")).toBeVisible({
    timeout: 30_000,
  });
}

async function fillRecovery(
  page: Page,
  recoveryKey: string,
  newPassword = NEW_PASSWORD,
): Promise<void> {
  await page.locator("#recovery-code").fill(recoveryKey);
  await page.locator("#recovery-new-password").fill(newPassword);
  await page.locator("#recovery-new-password-confirm").fill(newPassword);
}

async function expectEntryDecrypts(
  page: Page,
  date: string,
  title: string,
  body: string,
): Promise<void> {
  expect(await openEntry(page, date, NEW_PASSWORD)).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(title, {
    timeout: 150_000,
  });
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText(body, { timeout: 90_000 });
}

test("a wrong key is rejected safely and the correct key still works", async ({
  browser,
}) => {
  const entry = await seedEntry(browser, "recover-wrong");
  const { context, page } = await freshLockedSession(browser, entry.email);

  try {
    await openRecovery(page);
    const wrongKey = flipLastCharacter(entry.recoveryKey);
    await fillRecovery(page, wrongKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();

    await expect(page.getByText(/That recovery key didn't work/i)).toBeVisible({
      timeout: 60_000,
    });
    // Still locked; no master key was restored.
    await expect(page.locator("#recovery-code")).toBeVisible();
    // The attempted key is kept for a safe retry.
    await expect(page.locator("#recovery-code")).toHaveValue(wrongKey);

    // The correct key is still accepted afterwards.
    await page.locator("#recovery-code").fill(entry.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });

    await expectEntryDecrypts(page, entry.date, entry.title, entry.body);
  } finally {
    await context.close().catch(() => {});
  }
});

test("malformed, truncated, and invalid-character keys give a clear error", async ({
  browser,
}) => {
  const entry = await seedEntry(browser, "recover-malformed");
  const { context, page } = await freshLockedSession(browser, entry.email);

  try {
    await openRecovery(page);
    const resetButton = page.getByRole("button", {
      name: "Reset Diary Password",
    });
    // Sonner renders the visible toast plus an aria-live copy; match the
    // first (visible) one instead of tripping strict mode.
    const incompleteError = page.getByText(/isn't complete/i).first();

    await fillRecovery(page, "ABCD-EFGH");
    await resetButton.click();
    await expect(incompleteError).toBeVisible({ timeout: 30_000 });

    // A character outside the base32 alphabet is dropped, shortening the key.
    const invalidChar =
      entry.recoveryKey.slice(0, 5) + "0" + entry.recoveryKey.slice(6);
    await page.locator("#recovery-code").fill(invalidChar);
    await resetButton.click();
    await expect(incompleteError).toBeVisible({ timeout: 30_000 });

    // Truncated key.
    await page.locator("#recovery-code").fill(entry.recoveryKey.slice(0, 20));
    await resetButton.click();
    await expect(incompleteError).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#recovery-code")).toBeVisible();

    // The real key still works.
    await page.locator("#recovery-code").fill(entry.recoveryKey);
    await resetButton.click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, entry.date, entry.title, entry.body);
  } finally {
    await context.close().catch(() => {});
  }
});

test("another account's recovery key is rejected", async ({ browser }) => {
  const owner = await seedEntry(browser, "recover-owner");

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  const other = await createEncryptedAccountWithRecoveryKey(
    otherPage,
    "recover-other",
  );
  await otherContext.close();

  const { context, page } = await freshLockedSession(browser, owner.email);
  try {
    await openRecovery(page);
    await fillRecovery(page, other.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();

    await expect(page.getByText(/That recovery key didn't work/i)).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.locator("#recovery-code")).toBeVisible();

    // The owner's own key recovers the diary.
    await page.locator("#recovery-code").fill(owner.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, owner.date, owner.title, owner.body);
  } finally {
    await context.close().catch(() => {});
  }
});

test("a temporary network failure is retryable without partial state", async ({
  browser,
}) => {
  const entry = await seedEntry(browser, "recover-network");
  const { context, page } = await freshLockedSession(browser, entry.email);

  try {
    await openRecovery(page);
    await fillRecovery(page, entry.recoveryKey);
    const resetButton = page.getByRole("button", {
      name: "Reset Diary Password",
    });

    await context.setOffline(true);
    await resetButton.click();
    await expect(
      page.getByText("Recovery failed. Please try again."),
    ).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("#recovery-code")).toBeVisible();

    await context.setOffline(false);
    await expect(resetButton).toBeEnabled({ timeout: 30_000 });
    await resetButton.click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, entry.date, entry.title, entry.body);
  } finally {
    await context.setOffline(false).catch(() => {});
    await context.close().catch(() => {});
  }
});

test("cancelling and reloading midway never persist partial recovery state", async ({
  browser,
}) => {
  const entry = await seedEntry(browser, "recover-cancel");
  const { context, page } = await freshLockedSession(browser, entry.email);

  try {
    // Start recovery, then cancel back to the password form.
    await openRecovery(page);
    await fillRecovery(page, entry.recoveryKey);
    await page.getByRole("button", { name: "Back to Diary Password" }).click();
    await expect(page.locator("#diary-password")).toBeVisible();

    // Cancelling changed nothing: the original Diary Password still unlocks.
    // (This is the dashboard, so verify the gate clears — not an editor title.)
    await page.locator("#diary-password").fill(DIARY_PASSWORD);
    await page.getByRole("button", { name: "Unlock diary" }).click();
    await expect(page.locator("#diary-password")).toBeHidden({
      timeout: 150_000,
    });

    // Cold boot again, start recovery, and reload before submitting.
    await page.reload();
    await expect(page.locator("#diary-password")).toBeVisible({
      timeout: 90_000,
    });
    await openRecovery(page);
    await fillRecovery(page, entry.recoveryKey);
    await page.reload();
    await expect(page.locator("#diary-password")).toBeVisible({
      timeout: 90_000,
    });

    // Still recoverable with the same key + a new password.
    await openRecovery(page);
    await fillRecovery(page, entry.recoveryKey);
    await page.getByRole("button", { name: "Reset Diary Password" }).click();
    await expect(page.locator("#recovery-code")).toBeHidden({
      timeout: 150_000,
    });
    await expectEntryDecrypts(page, entry.date, entry.title, entry.body);
  } finally {
    await context.close().catch(() => {});
  }
});
