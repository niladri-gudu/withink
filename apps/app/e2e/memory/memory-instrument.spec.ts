import { expect, test } from "@playwright/test";

import { createEncryptedAccount, daysAgoISO } from "../helpers/app";
import { seedEncryptedEntries } from "../helpers/fixtures";

/**
 * End-to-end journey for the Memory Instrument surfaces.
 *
 * Behaviour under test: the new `/memory` route (created this session; no
 * existing spec covers it) renders threads, evolution, decisions, and
 * resurfacing from real encrypted entries, every evidence row links to its
 * source entry, and a resurfaced item can be dismissed.
 *
 * Entries are seeded through the real authenticated sync API with the same
 * password-derived master key the browser uses (`seedEncryptedEntries`), then
 * pulled and decrypted by the app through its normal local-first path. The
 * account is a real encrypted account; the plan tier is a simulated billed
 * subscription so cross-year history is inside the real backfill entitlement.
 *
 * Mandate, verbatim: "All five capabilities are accessible where appropriate."
 * "Every result must lead to its actual source entry." "Respect user dismissal
 * and preferences."
 */

test("memory surfaces read real entries and link back to them", async ({
  page,
}) => {
  test.setTimeout(600_000);

  await createEncryptedAccount(page, "memory");

  const firstDate = daysAgoISO(800);
  const secondDate = daysAgoISO(400);
  const sameDayLastYear = daysAgoISO(365);

  await seedEncryptedEntries(
    page,
    [
      {
        date: firstDate,
        title: "Lighthouse keeper",
        body: "^decision: I will take the long way home. The lighthouse taught me patience.",
      },
      {
        date: secondDate,
        title: "Lighthouse again",
        body: "The lighthouse came back today and I remembered the long way home.",
      },
      {
        date: sameDayLastYear,
        title: "A year ago today",
        // Deliberately no "lighthouse": a term in every document of a tiny
        // corpus is excluded by the engine's 30% document-ratio guard.
        body: "The jetty stands where it did last year.",
      },
    ],
    undefined,
    "pro",
  );

  // A full navigation drops the memory-only master key, so the diary gate
  // appears first; unlock it with the real password. The unlock also starts
  // the sync that pulls the seeded entries into the local cache.
  await page.goto("/memory");
  const password = page.locator("#diary-password");
  await password.waitFor({ state: "visible", timeout: 90_000 });
  await password.fill("quiet-river-stone");
  await page.getByRole("button", { name: "Unlock diary" }).click();
  await expect(password).toBeHidden({ timeout: 120_000 });

  await expect(
    page.getByRole("heading", { name: /Memory instrument/i }),
  ).toBeVisible({ timeout: 120_000 });

  // The register marks Memory as the current section.
  await expect(
    page
      .locator('nav[aria-label="Sections"]')
      .getByRole("link", { name: "Memory" }),
  ).toHaveAttribute("aria-current", "page");

  // Threads: the recurring term, its evidence, and a link to the source.
  await expect(
    page.getByRole("heading", { name: "lighthouse", exact: true }),
  ).toBeVisible({ timeout: 120_000 });
  const panel = page.getByRole("tabpanel");
  await expect(
    panel.locator(`a[href="/entries/${firstDate}"]`).first(),
  ).toBeVisible();

  // Evolution: trace the lighthouse thread and see dated appearances. Scope to
  // that thread's row — the corpus also yields other legitimate threads.
  const threadRow = panel.locator("li").filter({
    has: page.getByRole("heading", { name: "lighthouse", exact: true }),
  });
  await threadRow
    .getByRole("button", { name: "Trace its evolution" })
    .click();
  await expect(page.getByText(/dated appearances of/)).toBeVisible({
    timeout: 120_000,
  });
  await expect(
    panel.getByText(/lighthouse taught me patience/),
  ).toBeVisible();

  // Decisions: only the line the user explicitly marked.
  await page.getByRole("tab", { name: "Decisions" }).click();
  await expect(page.getByText(/I will take the long way home\./)).toBeVisible();

  // Resurfacing: the same calendar day last year, and a working dismissal.
  await page.getByRole("tab", { name: "Resurface" }).click();
  const region = page.getByRole("region", { name: "On this day" });
  await expect(region).toBeVisible({ timeout: 120_000 });
  await expect(region.getByText("A year ago today")).toBeVisible();
  await expect(
    region.locator(`a[href="/entries/${sameDayLastYear}"]`).first(),
  ).toBeVisible();

  await region
    .getByRole("button", { name: /Dismiss the memory/ })
    .first()
    .click();
  await expect(region.getByText("A year ago today")).toBeHidden();
});
