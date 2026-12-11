import { expect, test, type Page } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  signIn,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Multi-device sync safety. Two real browser contexts share one account, so
 * both hold genuine WebCrypto keys and talk to the real sync API. Device B is
 * driven offline to build a queued edit based on an older revision.
 *
 * Artifacts are disabled: these journeys type journal content.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

async function manifestEntry(page: Page, date: string) {
  const res = await page.request.get(`${BASE_URL}/api/sync/manifest`);
  if (!res.ok()) return null;
  const body = (await res.json().catch(() => ({ entries: [] }))) as {
    entries?: Array<{ date: string; deleted?: boolean; rev?: number }>;
  };
  return body.entries?.find((entry) => entry.date === date) ?? null;
}

/**
 * A second device (fresh browser context) is offered the per-device "Set a
 * diary PIN" onboarding after unlocking. It gates the shell (content becomes
 * inert), so dismiss it before interacting — the same real UI path the
 * first-run helper uses on device A.
 */
async function dismissOnboarding(page: Page): Promise<void> {
  const skip = page.getByRole("button", { name: "Maybe later" });
  await skip
    .waitFor({ state: "visible", timeout: 15_000 })
    .then(() => skip.click())
    .catch(() => {});
  await expect(page.getByRole("heading", { name: "Set a diary PIN" }))
    .toBeHidden({ timeout: 20_000 })
    .catch(() => {});
}

async function waitForTombstone(page: Page, date: string): Promise<void> {
  await expect
    .poll(() => manifestEntry(page, date), { timeout: 120_000 })
    .toMatchObject({ deleted: true });
}

test("two devices: a stale edit raises a conflict and both versions survive", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const date = daysAgoISO(0);

  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  const { email } = await createEncryptedAccount(pageA, "conflict-a");

  await openEntry(pageA, date);
  await writeEntry(pageA, {
    title: "A version one",
    body: "first body written on device A",
  });
  await waitForSaved(pageA);
  await waitForCloudSynced(pageA, [date]);

  // Device B signs in on a genuinely separate browser context.
  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await signIn(pageB, email);
  await unlockIfLocked(pageB);
  await dismissOnboarding(pageB);
  await openEntry(pageB, date);
  await expect(pageB.getByLabel("Journal entry title")).toHaveValue(
    "A version one",
    { timeout: 90_000 },
  );

  // Establish the content editor while still online. Going offline during a
  // cold editor load can stall the pending fetch and leave the skeleton up — a
  // load race, not the sync behavior under test. This makes the precondition
  // explicit without weakening any assertion.
  await expect(
    pageB.locator('[aria-label="Journal entry content"]'),
  ).toBeVisible({ timeout: 90_000 });

  // B now holds revision 1, goes offline, and queues its stale edit while it
  // still has the editor open. (Doing this before touching A avoids the shell
  // auto-gating B while it sits in the background.)
  await contextB.setOffline(true);
  await writeEntry(pageB, {
    title: "B offline version",
    body: "written on B while disconnected",
  });
  await waitForSaved(pageB);

  // A writes a newer revision while B is offline.
  await openEntry(pageA, date);
  await writeEntry(pageA, {
    title: "A version two",
    body: "second body written on device A",
  });
  await waitForSaved(pageA);
  await waitForCloudSynced(pageA, [date]);

  // Reconnect. The server rejects B's stale base revision and surfaces a
  // conflict instead of silently overwriting A's newer edit.
  await contextB.setOffline(false);
  await pageB.evaluate(() => window.dispatchEvent(new Event("online")));
  await unlockIfLocked(pageB);
  await dismissOnboarding(pageB);

  const banner = pageB.getByRole("region", { name: "Editing conflicts" });
  await expect(banner).toBeVisible({ timeout: 90_000 });
  await expect(banner.getByText(/changed on another device/)).toBeVisible();

  // Resolve by keeping this device's version, then prove it persisted.
  await banner
    .getByRole("button", { name: /Keep this device's version/ })
    .click();
  await expect(banner).toBeHidden({ timeout: 90_000 });

  await pageB.reload();
  await unlockIfLocked(pageB);
  await pageB.goto(`/entries/${date}`);
  await unlockIfLocked(pageB);
  await expect(pageB.getByLabel("Journal entry title")).toHaveValue(
    "B offline version",
    { timeout: 90_000 },
  );

  await contextA.close();
  await contextB.close();
});

test("a stale offline edit cannot resurrect a deleted entry", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const date = daysAgoISO(0);

  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  const { email } = await createEncryptedAccount(pageA, "delete-a");

  await openEntry(pageA, date);
  await writeEntry(pageA, {
    title: "Entry to delete",
    body: "this page will be deleted on device A",
  });
  await waitForSaved(pageA);
  await waitForCloudSynced(pageA, [date]);

  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  await signIn(pageB, email);
  await unlockIfLocked(pageB);
  await dismissOnboarding(pageB);
  await openEntry(pageB, date);
  await expect(pageB.getByLabel("Journal entry title")).toHaveValue(
    "Entry to delete",
    { timeout: 90_000 },
  );

  // Establish the content editor while still online (same cold-load race as
  // the conflict test): going offline mid-load can stall the skeleton.
  await expect(
    pageB.locator('[aria-label="Journal entry content"]'),
  ).toBeVisible({ timeout: 90_000 });

  // B holds the page, disconnects, and queues its stale edit while the editor
  // is still active.
  await contextB.setOffline(true);
  await writeEntry(pageB, {
    title: "Resurrected?",
    body: "this must not bring the deleted page back",
  });
  await waitForSaved(pageB);

  // A deletes the entry through the real timeline UI. A full navigation drops
  // the in-memory key, so unlock the fresh page first.
  await pageA.goto("/entries");
  await unlockIfLocked(pageA);
  await dismissOnboarding(pageA);
  await pageA
    .getByRole("button", { name: /Delete entry on/ })
    .first()
    .click();
  await pageA.getByRole("button", { name: "Delete", exact: true }).click();
  await waitForTombstone(pageA, date);

  await contextB.setOffline(false);
  await pageB.evaluate(() => window.dispatchEvent(new Event("online")));
  await unlockIfLocked(pageB);
  await dismissOnboarding(pageB);

  const banner = pageB.getByRole("region", { name: "Editing conflicts" });
  await expect(banner).toBeVisible({ timeout: 90_000 });
  await expect(banner.getByText(/deleted on another device/)).toBeVisible();

  // Accept the deletion: the local stale edit is discarded deliberately.
  await banner.getByRole("button", { name: /Accept deletion/ }).click();
  await expect(banner).toBeHidden({ timeout: 90_000 });

  // The server still holds the tombstone — the stale push did not resurrect it.
  await waitForTombstone(pageA, date);

  await pageB.goto(`/entries/${date}`);
  await unlockIfLocked(pageB);
  await expect(pageB.getByLabel("Journal entry title")).toHaveValue("", {
    timeout: 90_000,
  });

  await contextA.close();
  await contextB.close();
});
