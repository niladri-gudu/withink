import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  unlockIfLocked,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * F-03 — relevance ranking through the real palette, plus the zero-knowledge
 * privacy rule: a local search phrase is never written into the URL (the URL
 * is sent to the server on reload).
 */
test("title matches rank above body matches, and ZK queries stay out of the URL", async ({
  page,
}) => {
  test.setTimeout(420_000);

  await createEncryptedAccount(page, "search-ranking");

  // A title match that must outrank two body matches.
  await openEntry(page, daysAgoISO(1));
  await writeEntry(page, { title: "Lantern", body: "a short note" });
  await waitForSaved(page);

  await openEntry(page, daysAgoISO(0));
  await writeEntry(page, {
    title: "Quiet morning",
    body: "the lantern stayed lit until sunrise",
  });
  await waitForSaved(page);

  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await page.waitForURL(/\/$/);

  await page.getByRole("button", { name: "Search entries" }).click();
  const search = page.getByRole("combobox", { name: "Search entries" });
  await search.fill("lantern");

  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible({ timeout: 30_000 });
  expect(await options.count()).toBeGreaterThanOrEqual(2);
  const texts = await options.allTextContents();
  // The title match is first; a body match follows.
  expect(texts[0]).toContain("Lantern");
  expect(texts[1]).not.toContain("Lantern");
  expect(texts[1]?.toLowerCase()).toContain("lantern");

  // Footer reports the true total and how many are showing.
  await expect(page.getByText(/Showing \d+ of \d+/)).toBeVisible();

  await page.keyboard.press("Escape");

  // On the Entries page the phrase filters locally but is NOT mirrored to the
  // URL for a zero-knowledge account.
  await page.goto("/entries");
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  const field = page.getByPlaceholder("Search title, text, date…");
  await field.fill("lantern");
  await page.waitForTimeout(900);
  expect(page.url()).not.toContain("q=");
  await expect(page.getByText(/Lantern/).first()).toBeVisible({
    timeout: 30_000,
  });
});
