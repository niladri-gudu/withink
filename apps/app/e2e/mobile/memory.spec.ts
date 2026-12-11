import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Mobile journey for the Memory Instrument.
 *
 * Behaviour under test: the new `/memory` route (created this session; no
 * existing mobile spec covers it) is reachable from the phone dock's More
 * sheet, renders its tab rail at a phone width, and shows an honest empty
 * state for a journal with no cross-year thread.
 *
 * Mandate, verbatim: "All interfaces work on desktop and mobile web."
 * "Empty, loading, error, and locked states work."
 */
test("memory is reachable from the mobile dock and renders its surfaces", async ({
  page,
}) => {
  test.setTimeout(600_000);

  await createEncryptedAccount(page, "memory-mobile");

  await openEntry(page, daysAgoISO(0));
  await writeEntry(page, {
    title: "Harbour",
    body: "A single harbour note; nothing recurs yet.",
  });
  await waitForSaved(page);

  // The entry route is fullscreen; go to the dashboard, unlocking if the gate
  // appeared after the navigation.
  await page.goto("/");
  await unlockIfLocked(page, "quiet-river-stone", 90_000);

  await page.getByRole("button", { name: "More" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Memory" })
    .click();

  await expect(
    page.getByRole("heading", { name: /Memory instrument/i }),
  ).toBeVisible({ timeout: 120_000 });

  const tabs = page.getByRole("tablist", { name: "Memory surfaces" });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("tab")).toHaveCount(4);

  // One entry cannot form a cross-year thread: the empty state must be shown,
  // not a fabricated surface.
  await expect(page.getByRole("tab", { name: "Threads" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText("No recurring subjects yet.")).toBeVisible({
    timeout: 120_000,
  });
});
