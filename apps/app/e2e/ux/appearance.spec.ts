import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  signInThroughUi,
  unlockIfLocked,
} from "../helpers/app";

/**
 * Batch 5 — personalization integrity through the real UI.
 *
 * These journeys create their own encrypted account and drive the Appearance
 * controls a writer actually sees. They complement the unit tests for the
 * pure colour helpers.
 */

async function setRange(locator: Locator, value: number): Promise<void> {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function openSettings(page: Page): Promise<void> {
  await page.goto("/settings");
  await unlockIfLocked(page);
  await expect(page.getByLabel("Interface size")).toBeVisible({
    timeout: 90_000,
  });
  // The controls render with the server HTML before React attaches the change
  // handlers; setting a slider earlier would only move the DOM value.
  await page.waitForLoadState("networkidle");
}

/** Reads one preference from the active account's scoped namespace. */
async function scopedPref(page: Page, key: string): Promise<string | null> {
  return page.evaluate((prefKey) => {
    const accountId = localStorage.getItem("withink-active-account");
    return accountId
      ? localStorage.getItem(
          accountId + String.fromCharCode(0) + prefKey,
        )
      : localStorage.getItem(prefKey);
  }, key);
}

async function signOut(page: Page): Promise<void> {
  await page.locator("aside button[aria-haspopup='menu']").click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 120_000 });
}

async function themeColorContents(page: Page): Promise<(string | null)[]> {
  return page
    .locator('meta[name="theme-color"]')
    .evaluateAll((metas) => metas.map((meta) => meta.getAttribute("content")));
}

test("one interface-size control survives reload and resets through a dialog", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await createEncryptedAccount(page, "appearance-size");
  await openSettings(page);

  // SET-03: the duplicate "Visual scale" control and its key are gone.
  await expect(page.getByText("Visual scale")).toHaveCount(0);
  await expect(page.getByText("Detect this device")).toHaveCount(0);
  await expect(page.getByLabel("Interface size")).toHaveCount(1);

  await setRange(page.getByLabel("Interface size"), 1.075);
  await expect
    .poll(() => scopedPref(page, "withink-ui-scale"))
    .toBe("1.075");

  await page.reload();
  await unlockIfLocked(page);
  await expect(page.getByLabel("Interface size")).toHaveValue("1.075");

  // SET-14: one clearly named reset, behind a confirmation.
  await page.getByRole("button", { name: "Reset appearance settings" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Reset appearance?")).toBeVisible();
  await page.getByRole("button", { name: "Keep my look" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Interface size")).toHaveValue("1.075");

  await page.getByRole("button", { name: "Reset appearance settings" }).click();
  await page
    .getByRole("button", { name: "Reset appearance", exact: true })
    .click();
  await expect(page.getByLabel("Interface size")).toHaveValue("1");
  await expect
    .poll(() => scopedPref(page, "withink-ui-scale"))
    .toBe("1");
});

test("reading width narrows the editor column", async ({ page }) => {
  test.setTimeout(300_000);
  await createEncryptedAccount(page, "appearance-width");
  await openSettings(page);

  // Home is the slider minimum (52 characters) and a real key gesture, so it
  // goes through React exactly as a writer's arrow key would.
  const reading = page.getByLabel("Reading width");
  await reading.focus();
  await reading.press("Home");
  await expect
    .poll(() => scopedPref(page, "withink-reading-width"))
    .toBe("52");

  await openEntry(page, daysAgoISO(0));
  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const measure = await editor.evaluate((element) => {
    const styles = getComputedStyle(element);
    const parent = element.parentElement?.getBoundingClientRect().width ?? 0;
    return {
      maxWidth: styles.maxWidth,
      width: element.getBoundingClientRect().width,
      parentWidth: parent,
    };
  });

  // SET-05: `max-w-none` no longer overrides the chosen measure, and the
  // centred column is narrower than its padded shell.
  expect(measure.maxWidth).not.toBe("none");
  expect(measure.width).toBeLessThanOrEqual(parseFloat(measure.maxWidth) + 1);
  expect(measure.width).toBeLessThan(measure.parentWidth);
});

test("appearance follows the account across sign-out and account switching", async ({
  page,
}) => {
  test.setTimeout(600_000);

  const accountA = await createEncryptedAccount(page, "appearance-account-a");
  await openSettings(page);
  await setRange(page.getByLabel("Interface size"), 1.075);
  await expect
    .poll(() => scopedPref(page, "withink-ui-scale"))
    .toBe("1.075");
  await signOut(page);

  // A second account on the same browser starts from its own defaults.
  // Clear the previous account's session-scoped signup card first (the
  // production sign-out also clears it; this keeps the journey independent).
  await page.evaluate(() =>
    sessionStorage.removeItem("withink.pendingVerificationEmail"),
  );
  await createEncryptedAccount(page, "appearance-account-b");
  await openSettings(page);
  await expect(page.getByLabel("Interface size")).toHaveValue("1");
  expect(await scopedPref(page, "withink-ui-scale")).toBeNull();
  await signOut(page);

  // Returning to account A restores A's choice, not B's.
  await signInThroughUi(page, accountA.email);
  await unlockIfLocked(page);
  await openSettings(page);
  await expect(page.getByLabel("Interface size")).toHaveValue("1.075");
});

test("explicit Night and Daylight drive the browser chrome metadata", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await createEncryptedAccount(page, "appearance-theme");
  await openSettings(page);

  const lightGroup = page.getByRole("group", { name: "Light", exact: true });

  await lightGroup.getByRole("button", { name: "Night" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  // Midnight sky, explicit Night: every theme-color meta carries the dark
  // ground, so the OS media query cannot pick a daylight colour.
  await expect
    .poll(async () => {
      const contents = await themeColorContents(page);
      return contents.length > 0 && contents.every((c) => c === "#0E1120");
    })
    .toBe(true);
  expect(
    await page
      .locator("html")
      .evaluate((el) => getComputedStyle(el).colorScheme),
  ).toBe("dark");

  await lightGroup.getByRole("button", { name: "Daylight" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect
    .poll(async () => {
      const contents = await themeColorContents(page);
      return contents.length > 0 && contents.every((c) => c === "#F6F8FA");
    })
    .toBe(true);
  expect(
    await page
      .locator("html")
      .evaluate((el) => getComputedStyle(el).colorScheme),
  ).toBe("light");

  // A reload must not leave stale metadata behind.
  await page.reload();
  await unlockIfLocked(page);
  await expect
    .poll(async () => {
      const contents = await themeColorContents(page);
      return contents.length > 0 && contents.every((c) => c === "#F6F8FA");
    })
    .toBe(true);
});
