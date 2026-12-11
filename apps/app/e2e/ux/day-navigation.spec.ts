import { expect, test } from "@playwright/test";

import { createEncryptedAccount, daysAgoISO, openEntry } from "../helpers/app";

/**
 * CORE-01: the editor header moves through consecutive days without returning
 * to the timeline, stops at today, and Alt+arrows never steal a keystroke from
 * a text field.
 */
test("day arrows and Alt+arrows move through days without a reload", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "daynav");

  const twoDaysAgo = daysAgoISO(2);
  const yesterday = daysAgoISO(1);
  const today = daysAgoISO(0);

  await openEntry(page, twoDaysAgo);
  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const previous = page.getByRole("button", { name: "Previous day" });
  const next = page.getByRole("button", { name: "Next day" });

  // Two legitimate `<time>` elements are visible on this route: the sidebar's
  // site-chrome date and the editor's entry-day readout. Scope to the editor
  // toolbar (the `<header>` that owns the previous-day control) rather than
  // matching any visible time element.
  const entryDay = page
    .locator("header")
    .filter({ has: page.getByRole("button", { name: "Previous day" }) })
    .locator("time");

  await expect(previous).toBeEnabled();
  await expect(next).toBeEnabled();

  await next.click();
  await expect(page).toHaveURL(new RegExp(`/entries/${yesterday}`));
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(entryDay).toContainText("Yesterday");

  await next.click();
  await expect(page).toHaveURL(new RegExp(`/entries/${today}`));
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(entryDay).toContainText("Today");
  // The future is unwritten: the last page cannot go forward.
  await expect(next).toBeDisabled();

  // Typing safety: Alt+← inside a text field must not navigate.
  const title = page.locator('input[aria-label="Journal entry title"]:visible');
  await title.click();
  await page.keyboard.press("Alt+ArrowLeft");
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(new RegExp(`/entries/${today}`));

  // Outside a text field the same chord moves a day.
  await entryDay.click();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(page).toHaveURL(new RegExp(`/entries/${yesterday}`));
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(entryDay).toContainText("Yesterday");
});

test("the previous arrow stops at an empty day beyond the writing window", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "daywindow");

  // Free accounts can write the last 14 days; day 14 is the oldest writable
  // empty page, so its previous arrow is disabled with an explanation.
  const oldestWritable = daysAgoISO(14);
  await openEntry(page, oldestWritable);
  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const previous = page.getByRole("button", { name: "Previous day" });
  await expect(previous).toBeDisabled();
  await expect(previous).toHaveAttribute("title", /writing window/i);
});
