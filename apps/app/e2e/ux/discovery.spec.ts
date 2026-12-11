import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Batch 3 — discovery. The same local search engine must be reachable from the
 * desktop rail and Cmd/Ctrl+K, Settings deep links must land on the right
 * section, and the phone dock must group More and light up while inside it.
 */
test("global search opens from the rail and the keyboard, with empty and no-result states", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "discovery");
  const date = daysAgoISO(3);
  const title = "Harbour light notes";
  await openEntry(page, date);
  await writeEntry(page, {
    title,
    body: "The marker-phrase harbour bell rang twice before dawn.",
  });
  await waitForSaved(page);

  // Leave the editor through the app (a full page load would drop the
  // memory-only master key and re-gate the diary).
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await page.waitForURL(/\/$/);

  await page.getByRole("button", { name: "Search entries" }).click();
  const search = page.getByRole("combobox", { name: "Search entries" });
  await expect(search).toBeVisible();
  await expect(
    page.getByText("Search every page you have written"),
  ).toBeVisible();

  await search.fill("marker-phrase");
  const result = page.getByRole("option", { name: new RegExp(title) });
  await expect(result).toBeVisible();
  await result.click();
  await page.waitForURL(new RegExp(`/entries/${date}`));

  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await page.waitForURL(/\/$/);
  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("combobox", { name: "Search entries" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("combobox", { name: "Search entries" }),
  ).toBeHidden();

  await page.getByRole("button", { name: "Search entries" }).click();
  await search.fill("zzzz-no-such-page");
  await expect(page.getByText(/No pages match/)).toBeVisible();
});

test("paywall and legacy links land on the Plan & billing section", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "settings-deeplink");

  // Stay inside the SPA so the in-memory master key survives.
  await page
    .locator("aside")
    .getByRole("link", { name: "Settings" })
    .click();
  await page.waitForURL(/\/settings/);

  await page.evaluate(() => {
    window.location.hash = "billing";
  });
  const billing = page.locator("#billing");
  await expect(billing).toBeVisible();
  await expect(billing).toContainText("Plan & billing");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe("billing");

  // The older anchor still resolves to the same section.
  await page.evaluate(() => {
    window.location.hash = "settings-plan";
  });
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe("billing");

  // Export is one plain link away from Privacy & security.
  await page.getByRole("link", { name: "Download a copy" }).click();
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.id))
    .toBe("data-export");
  await expect(
    page.getByRole("button", { name: "Download a copy" }),
  ).toBeVisible();
});

test("phone More is grouped, marks the active section, and opens search", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await page.setViewportSize({ width: 390, height: 844 });
  await createEncryptedAccount(page, "mobile-discovery");

  // Reach Settings through the grouped More sheet (client navigation keeps
  // the unlocked diary in memory).
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Settings" }).click();
  await page.waitForURL(/\/settings/);

  // Writing lives only in the dock now; the masthead offers search.
  await expect(
    page.getByRole("link", { name: "Search entries" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Write today's entry" }),
  ).toHaveCount(1);

  const more = page.getByRole("button", { name: "More" });
  await expect(more.locator("svg")).toHaveClass(/text-accent/);

  await more.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Library" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Discover" })).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await sheet.getByRole("link", { name: "Search" }).click();
  await page.waitForURL(/\/entries#entry-search/);
  await expect(
    page.getByRole("textbox", { name: "Search entries" }),
  ).toBeFocused();
});
