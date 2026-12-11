import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
} from "../helpers/app";

/**
 * Batch 5 on a real phone descriptor (Pixel 7: isMobile + hasTouch + mobile
 * UA). Reading width cannot visibly narrow a 412px column — the preference's
 * minimum is wider than the phone — so this journey asserts the measure is
 * applied (not `max-width: none`) and that the interface-size control is
 * singular and survives reload.
 */
test("phone: one interface-size control and an applied reading measure", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await createEncryptedAccount(page, "mobile-appearance");

  await page.goto("/settings#appearance");
  await unlockIfLocked(page);
  await expect(page.getByLabel("Interface size")).toBeVisible({
    timeout: 90_000,
  });
  await page.waitForLoadState("networkidle");

  await expect(page.getByText("Visual scale")).toHaveCount(0);
  await expect(page.getByLabel("Interface size")).toHaveCount(1);

  // Home lands on the slider minimum (52) through a real key gesture.
  const reading = page.getByLabel("Reading width");
  await reading.focus();
  await reading.press("Home");
  // Appearance preferences are account-scoped since Batch 6.5
  // (`<accountId>\0withink-*`); the legacy browser-wide key is only an
  // upgrade fallback.
  const accountId = await page.evaluate(() =>
    localStorage.getItem("withink-active-account"),
  );
  expect(accountId).toBeTruthy();
  const readingWidthKey = `${accountId}${String.fromCharCode(0)}withink-reading-width`;
  await expect
    .poll(() =>
      page.evaluate((key) => localStorage.getItem(key), readingWidthKey),
    )
    .toBe("52");

  await page.reload();
  await unlockIfLocked(page);
  await expect(page.getByLabel("Interface size")).toHaveValue("1");

  await openEntry(page, daysAgoISO(0));
  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const maxWidth = await editor.evaluate(
    (element) => getComputedStyle(element).maxWidth,
  );
  expect(maxWidth).not.toBe("none");
  expect(parseFloat(maxWidth)).toBeGreaterThan(0);
});
