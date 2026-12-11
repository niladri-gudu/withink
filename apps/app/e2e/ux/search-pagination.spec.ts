import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  readLocalStoreCount,
  storageContains,
  unlockIfLocked,
} from "../helpers/app";
import { seedEncryptedEntries } from "../helpers/fixtures";

/**
 * F-03/Batch 6.6 — pagination beyond the 24-row first page, in a real browser.
 *
 * The Free tier allows 14 days of backfill and one entry per date, so a real
 * account cannot reach 25 matches. The fixture provisions a billed tier in the
 * isolated harness DB and pushes encrypted entries through the real sync API;
 * the browser then pulls and decrypts them normally. Production limits are
 * unchanged.
 *
 * 25 title matches + 5 body matches = 30 matching pages. The first page must
 * show the 24 newest title matches; "Show more" must reveal the 25th title
 * match (an OLDER page) before any body match, with no duplicates.
 */
test("search pages past 24 results, preserves ranking, and keeps ZK queries local", async ({
  page,
}) => {
  test.setTimeout(900_000);

  const query = "harbor";
  const leaked: string[] = [];
  page.on("request", (request) => {
    const body = request.postData() ?? "";
    if (
      request.url().toLowerCase().includes(query) ||
      body.toLowerCase().includes(query)
    ) {
      leaked.push(request.url());
    }
  });

  await createEncryptedAccount(page, "search-pagination");

  // Honest empty state on a device that genuinely has no cached pages yet.
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+K" : "Control+K",
  );
  const search = page.getByRole("combobox", { name: "Search entries" });
  await search.fill(query);
  await expect(page.getByText("Nothing found on this device yet")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText(/Pages from the cloud may still be syncing/i),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // 25 title matches, newest first; 5 body-only matches on older dates.
  const titleEntries = Array.from({ length: 25 }, (_, index) => {
    const n = index + 1;
    return {
      date: daysAgoISO(n),
      title: `Harbor log ${String(n).padStart(2, "0")}`,
      body: "a quiet note on the water",
    };
  });
  const bodyEntries = Array.from({ length: 5 }, (_, index) => {
    const n = index + 26;
    return {
      date: daysAgoISO(n),
      title: `Field note ${String(n).padStart(2, "0")}`,
      body: "the harbor at dawn",
    };
  });
  await seedEncryptedEntries(page, [...titleEntries, ...bodyEntries]);

  // Pull the seeded ciphertext through the normal local-first path.
  await page.goto("/entries");
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await expect
    .poll(() => readLocalStoreCount(page, "metadata_cache"), {
      timeout: 180_000,
    })
    .toBeGreaterThanOrEqual(30);

  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+K" : "Control+K",
  );
  await search.fill(query);

  // Scope to the palette: the Entries page behind it also renders <select>
  // options, which must not be counted as search results.
  const results = page.getByRole("listbox", { name: "Search results" });
  const options = results.getByRole("option");
  const footer = page.getByText(/Showing \d+ of \d+/);

  // Page one: exactly 24 rows, all title matches.
  await expect(options).toHaveCount(24, { timeout: 60_000 });
  await expect(footer).toHaveText(/Showing 24 of 30/);
  const firstPageTitles = await options.allTextContents();
  for (const text of firstPageTitles) {
    expect(text).toContain("Harbor log");
  }
  expect(firstPageTitles[0]).toContain("Harbor log 01");

  // Show more reveals the remaining six and nothing is duplicated.
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(options).toHaveCount(30, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await expect(footer).toHaveText(/Showing 30 of 30/);

  const texts = await options.allTextContents();
  const dates = await options.evaluateAll((elements) =>
    elements.map((element) =>
      element.querySelector("time")?.getAttribute("datetime"),
    ),
  );
  expect(new Set(dates).size).toBe(30);

  // Ranking is stable across the page boundary: the oldest title match comes
  // before every body-only match, and the oldest page is reachable.
  expect(texts[24]).toContain("Harbor log 25");
  for (const text of texts.slice(25)) {
    expect(text).toContain("Field note");
  }
  expect(dates[24]).toBe(daysAgoISO(25));
  expect(dates[29]).toBe(daysAgoISO(30));

  // A narrower query reports the partial archive honestly.
  await search.fill("dawn");
  await expect(options).toHaveCount(5, { timeout: 30_000 });
  await expect(
    page.getByText(/Showing 5 of 5 \(30 pages on this device\)/),
  ).toBeVisible();

  // No matches is a match-free answer, not an empty diary.
  await search.fill("zzzznotaword");
  await expect(page.getByText(/No pages match/)).toBeVisible({
    timeout: 30_000,
  });

  // Zero-knowledge: the query never leaves the device or reaches the URL.
  expect(leaked).toEqual([]);
  expect(page.url().toLowerCase()).not.toContain(query);
  expect(await storageContains(page, query)).toBe(false);

  // A refresh keeps the query out of the URL and the reopened palette starts
  // fresh (the intended zero-knowledge behavior), then still searches.
  await search.fill(query);
  await expect(options.first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  expect(page.url().toLowerCase()).not.toContain(query);

  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+K" : "Control+K",
  );
  await expect(search).toHaveValue("");
  await search.fill(query);
  await expect(options.first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(options).toHaveCount(24);
});
