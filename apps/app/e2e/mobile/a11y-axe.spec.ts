import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  unlockIfLocked,
} from "../helpers/app";
import { expectNoSeriousA11yViolations } from "../helpers/axe";

/**
 * Batch 6.6 — automated accessibility at the Pixel 7 descriptor (touch +
 * mobile UA). Covers the dock, the More sheet, and the fullscreen editor,
 * which the desktop project does not render.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

test("phone navigation, More sheet, and editor have no serious violations", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "mobile-a11y");
  await expectNoSeriousA11yViolations(page, "mobile dashboard");

  await page.goto("/entries");
  // A full navigation drops the memory-only master key; unlock so the dock and
  // entries surface are what gets audited, not the unlock gate.
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "mobile entries");

  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("heading", { name: "More" })).toBeVisible({
    timeout: 30_000,
  });
  await expectNoSeriousA11yViolations(page, "mobile more sheet");
  await page.keyboard.press("Escape");

  await openEntry(page, daysAgoISO(0));
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "mobile editor");
});
