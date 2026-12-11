import { expect, test } from "@playwright/test";

import {
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  signIn,
  signUp,
  uniqueEmail,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Batch 6 — first-run at a real Pixel 7 descriptor (touch + mobile UA).
 *
 * Covers the surfaces the desktop suite cannot: the recovery key's copy
 * target size, horizontal fit of the setup gate at phone width, and the phone
 * editor/save readout after onboarding.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });
test.setTimeout(600_000);

test("the setup gate and first entry stay usable on a phone", async ({
  page,
}) => {
  const email = uniqueEmail("mobile-onboard");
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

  const codeEl = page.locator("#zk-recovery-code");
  await codeEl.waitFor({ state: "visible", timeout: 60_000 });
  await codeEl.scrollIntoViewIfNeeded();
  await expect(codeEl).toBeVisible();

  const copy = page.getByRole("button", { name: "Copy" });
  await copy.scrollIntoViewIfNeeded();
  const box = await copy.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(43.5);
  expect(box!.width).toBeGreaterThanOrEqual(43.5);

  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);

  await page.locator('label[for="zk-recovery-warning"]').click();
  await page.locator('label[for="zk-setup-warning"]').click();
  await page.getByRole("button", { name: "Create Diary Password" }).click();
  await expect(page.locator("#zk-setup-pwd")).toBeHidden({ timeout: 120_000 });

  const date = daysAgoISO(0);
  await openEntry(page, date);
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toBeVisible({ timeout: 120_000 });

  await writeEntry(page, {
    title: "Phone first page",
    body: "Written on a phone, saved and readable.",
  });
  await waitForSaved(page);
});
