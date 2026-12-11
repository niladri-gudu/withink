import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Batch 4 — mobile writing foundations (browser/PWA).
 *
 * Runs under the `mobile` Playwright project (Pixel 7 descriptor: isMobile +
 * hasTouch + mobile UA), not a narrow desktop viewport. The OS soft keyboard
 * cannot be emulated by Playwright; caret/keyboard behaviour is covered by the
 * pure caret-math unit test and the manual device checklist.
 */
test("phone editor chrome fits, targets are 44px, and offline save is readable", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "mobile-editor");
  const date = daysAgoISO(0);
  await openEntry(page, date);
  await writeEntry(page, {
    title: "Phone page",
    body: "A quiet line written on a small screen.",
  });
  await waitForSaved(page);

  const viewport = page.viewportSize()!;
  const header = page.locator("header").first();
  await expect(header).toBeVisible();

  // The fullscreen editor owns the viewport: no bottom dock, no masthead.
  await expect(
    page.getByRole("navigation", { name: "Journal navigation" }),
  ).toHaveCount(0);

  // The top row must not overflow its own box at phone width.
  const headerOverflow = await header
    .locator(":scope > div")
    .first()
    .evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(headerOverflow).toBeLessThanOrEqual(1);

  // Every visible action in the row (back, day arrows, page actions) is a
  // 44px visible target.
  const headerTargets = header.locator("a, button");
  const targetCount = await headerTargets.count();
  expect(targetCount).toBeGreaterThanOrEqual(4);
  for (let i = 0; i < targetCount; i++) {
    const target = headerTargets.nth(i);
    if (!(await target.isVisible())) continue;
    const box = await target.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(43.5);
    expect(box!.width).toBeGreaterThanOrEqual(43.5);
  }

  const titleBox = await page.getByLabel("Journal entry title").boundingBox();
  expect(titleBox!.height).toBeGreaterThanOrEqual(44);

  // The formatting dock is reachable and every visible button is a 44px
  // target that stays inside the viewport (the row scrolls rather than clips).
  const toolbar = page.getByRole("toolbar", { name: "Formatting options" });
  await expect(toolbar).toBeVisible();
  const toolbarButtons = toolbar.getByRole("button");
  const toolbarCount = await toolbarButtons.count();
  expect(toolbarCount).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < toolbarCount; i++) {
    const button = toolbarButtons.nth(i);
    if (!(await button.isVisible())) continue;
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(43.5);
    expect(box!.width).toBeGreaterThanOrEqual(43.5);
    expect(box!.x).toBeGreaterThanOrEqual(-0.5);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5);
  }

  // Offline: the phone strip must say the page is safe locally and will sync,
  // never claim it reached the cloud.
  await page.context().setOffline(true);
  const editor = page.locator('[aria-label="Journal entry content"]');
  await editor.click();
  await page.keyboard.type(" More words while the network is away.");
  const offlineLabel = page.getByText(/Offline · saved/).first();
  await expect(offlineLabel).toBeVisible({ timeout: 30_000 });
  const offlineBox = await offlineLabel.boundingBox();
  expect(offlineBox!.x).toBeGreaterThanOrEqual(0);
  expect(offlineBox!.x + offlineBox!.width).toBeLessThanOrEqual(
    viewport.width + 0.5,
  );
  await expect(page.getByText(/Saved · \d{2}:\d{2}/)).toHaveCount(0);
  await page.context().setOffline(false);
});

test("phone zen is reachable from Page actions and restores chrome", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "mobile-zen");
  await openEntry(page, daysAgoISO(0));
  await writeEntry(page, {
    title: "Zen test",
    body: "One line to give the page something to read.",
  });

  const header = page.locator("header").first();
  await page.getByRole("button", { name: "Page actions" }).click();
  await page.getByRole("button", { name: "Focus mode" }).click();

  // Zen hides the top row and the floating dock entirely.
  await expect(header).toBeHidden();
  await expect(
    page.getByRole("toolbar", { name: "Formatting options" }),
  ).toBeHidden();

  // Tapping the page reveals the toolbar without leaving zen.
  await page.locator('[aria-label="Journal entry content"]').click();
  const toolbar = page.getByRole("toolbar", { name: "Formatting options" });
  await expect(toolbar).toBeVisible();
  await expect(header).toBeHidden();

  // The dock carries its own exit, so focus mode is never a trap.
  await page.getByRole("button", { name: "Exit focus mode" }).first().click();
  await expect(header).toBeVisible();
});

test("signing out on a phone asks first", async ({ page }) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "mobile-signout");
  await openEntry(page, daysAgoISO(0));
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await page.waitForURL(/\/$/);

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Sign out of your diary?" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Stay signed in" }).click();
  await expect(
    page.getByRole("heading", { name: "Sign out of your diary?" }),
  ).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
});
