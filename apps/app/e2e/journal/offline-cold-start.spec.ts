import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  storageContains,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * F-01 — offline cold start for zero-knowledge accounts.
 *
 * The service worker caches the rendered shell ONLY for accounts presenting
 * the `withink-zk` hint cookie (whose server HTML contains no plaintext). It
 * serves that document on a failed navigation, so closing the PWA and opening
 * it again with no network still reaches the local unlock screen and the
 * on-device encrypted entry.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const DATE = daysAgoISO(2);
const TITLE = "A page kept through the outage";
const MARKER = "written before the network disappeared entirely";

test("a zero-knowledge shell reopens offline and decrypts the local entry", async ({
  context,
  page,
}) => {
  test.setTimeout(720_000);

  await createEncryptedAccount(page, "offline-cold-start");
  await openEntry(page, DATE);
  await writeEntry(page, { title: TITLE, body: MARKER });
  await waitForSaved(page);
  await waitForCloudSynced(page, [DATE]);

  // Wait for the service worker to control this page, then reload once so the
  // entry document is fetched THROUGH the worker and cached as a shell.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(
    () => navigator.serviceWorker?.controller !== null,
    undefined,
    { timeout: 60_000 },
  );
  await page.goto(`/entries/${DATE}`);
  await page.waitForLoadState("domcontentloaded");
  // Give the worker's network-first handler a moment to finish caching.
  await page.waitForTimeout(1000);

  // Cold start with no network: a full navigation must be served from the
  // account's cached shell, not Chromium's network error page.
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });

  // The honest "not opened on this device yet" card must NOT be what renders.
  await expect(page.getByText(/hasn’t been opened/i)).toHaveCount(0);

  // The local Diary Password unlock works offline: derivation + verification
  // are entirely client-side; only the session-cookie mint needs the network.
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(TITLE, {
    timeout: 150_000,
  });
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText(MARKER, { timeout: 90_000 });

  // Still zero-knowledge: neither browser storage nor the service-worker
  // cache contains the plaintext.
  expect(await storageContains(page, MARKER)).toBe(false);
  expect(await storageContains(page, TITLE)).toBe(false);
  const cacheHasPlaintext = await page.evaluate(async (marker) => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        if (!response) continue;
        const text = await response.text().catch(() => "");
        if (text.includes(marker)) return true;
      }
    }
    return false;
  }, MARKER);
  expect(cacheHasPlaintext).toBe(false);

  // A date this device never opened has no cached shell. The honest offline
  // card must say so instead of presenting an empty diary.
  await page.goto(`/entries/${daysAgoISO(20)}`, {
    waitUntil: "domcontentloaded",
  });
  await expect(
    page.getByText(/hasn.t been opened on this device yet/i),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("The first page")).toHaveCount(0);

  // The full navigation dropped the memory-only key. Returning to the opened
  // page offline must serve its cached shell and unlock again locally.
  await page.goto(`/entries/${DATE}`, { waitUntil: "domcontentloaded" });
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(TITLE, {
    timeout: 150_000,
  });

  // Back online the normal server-rendered boot resumes.
  await context.setOffline(false);
  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await expect(page.getByLabel("Journal entry title")).toHaveValue(TITLE, {
    timeout: 150_000,
  });
});
