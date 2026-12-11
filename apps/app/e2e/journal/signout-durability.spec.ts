import { expect, test } from "@playwright/test";

import {
  ACCOUNT_PASSWORD,
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  readPendingSyncCount,
  signIn,
  writeEntry,
} from "../helpers/app";

/**
 * Phase 4A — local durability around session teardown.
 *
 * Sign-out must never silently discard encrypted edits that have not reached
 * the cloud. (Account deletion's local purge is covered by a component test:
 * the isolated E2E R2 mock cannot complete the server-side deletion.)
 */
test.use({ trace: "off", video: "off", screenshot: "off" });
test.setTimeout(300_000);

test("sign-out refuses to drop an unsynced offline edit, then succeeds after reconnect", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    const { email } = await createEncryptedAccount(page, "signout-durability");
    const date = daysAgoISO(1);
    const title = "Offline edit before sign out";
    const body = "This synthetic sentence must reach the cloud before logout.";

    await openEntry(page, date);
    // The unlock reveals the shell before the cold-device entry fetch lands.
    // Wait for the editor while still online, THEN go offline so the fetch is
    // not aborted and only the cloud push is blocked.
    await page
      .locator('[aria-label="Journal entry content"]')
      .waitFor({ state: "visible", timeout: 90_000 });
    await context.setOffline(true);
    await writeEntry(page, { title, body });

    // The local copy is safe; the cloud push is queued. The queue item is
    // written only after the encrypted document lands locally.
    await expect
      .poll(() => readPendingSyncCount(page), { timeout: 90_000 })
      .toBeGreaterThan(0);

    // First sign-out attempt: blocked, session kept, queue intact.
    await page.locator("aside button[aria-haspopup='menu']").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByText(/haven't reached the cloud yet/i)).toBeVisible({
      timeout: 30_000,
    });
    expect(page.url()).toContain(`/entries/${date}`);
    expect(await readPendingSyncCount(page)).toBeGreaterThan(0);

    // Reconnect and retry: the edit syncs, then sign-out can tear down.
    await context.setOffline(false);
    await page.locator("aside button[aria-haspopup='menu']").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 120_000 });
    expect(await readPendingSyncCount(page)).toBe(0);

    // A fresh device proves the queued edit actually reached the cloud.
    const freshContext = await browser.newContext();
    const fresh = await freshContext.newPage();
    try {
      await signIn(fresh, email, ACCOUNT_PASSWORD);
      expect(await openEntry(fresh, date, DIARY_PASSWORD)).toBe(true);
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
    await context.setOffline(false).catch(() => {});
    await context.close().catch(() => {});
  }
});
