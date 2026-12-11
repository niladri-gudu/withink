import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  chromium,
  expect,
  test,
  type BrowserContext,
  type Page,
} from "@playwright/test";

import { findServerActionId } from "../helpers/actions";
import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  readPendingSyncCount,
  storageContains,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";
import { readActiveAccountId, readLocalStoreKeys } from "../helpers/db";

/**
 * Phase 4B.1 — abrupt closure immediately after a durable local write.
 *
 * A *persistent* browser profile is used so a full context teardown and
 * relaunch keeps the on-disk IndexedDB — the same thing a user gets when the
 * browser process is killed. The durable write boundary is
 * `putLocalEntryAtomic` (metadata + document + queue + sync index in ONE
 * transaction). Once it resolves, the edit must survive even if the cloud push
 * never ran.
 *
 * No arbitrary sleeps are used to simulate durability: the "Saved" readout is
 * emitted only after that transaction resolves, and the queue key is read
 * directly from IndexedDB as a second confirmation.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

const DATE = daysAgoISO(1);
const TITLE = "A page written at the edge";
const MARKER = "the last line before the window closed on its own";

function launchPersistent(userDataDir: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(userDataDir, {
    headless: true,
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 900 },
  });
}

async function firstPage(context: BrowserContext): Promise<Page> {
  return context.pages()[0] ?? (await context.newPage());
}

/**
 * Abort ONLY the cloud-push Server Action, leaving unlock and editor-load
 * actions intact. This proves the content came from on-disk IndexedDB before
 * the queued edit is allowed to reach the server.
 */
async function blockPushAction(
  page: Page,
  pushActionId: string,
): Promise<void> {
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] === pushActionId
    ) {
      await route.abort().catch(() => {});
      return;
    }
    await route.continue().catch(() => {});
  });
}

async function expectLocalRecoveryOnlineWithSyncBlocked(
  context: BrowserContext,
  pushActionId: string,
): Promise<void> {
  const page = await firstPage(context);
  await blockPushAction(page, pushActionId);

  // The session + local profile persisted, but the in-memory key did not.
  await page.goto(`/entries/${DATE}`);
  await page.waitForLoadState("domcontentloaded");
  // The first boot runs ProfileSeeder (which restores the non-secret
  // `withink-zk` hint); a fresh boot then engages the IndexedDB-first shell.
  await page.reload();
  await page.waitForLoadState("domcontentloaded");

  // The atomic write is on disk under this account's namespace.
  const accountId = await readActiveAccountId(page);
  expect(accountId).toBeTruthy();
  const scopedDate = `${accountId}${String.fromCharCode(0)}${DATE}`;
  expect(await readLocalStoreKeys(page, "metadata_cache")).toContain(
    scopedDate,
  );
  expect(await readLocalStoreKeys(page, "document_cache")).toContain(
    scopedDate,
  );

  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);

  await expect(page.getByLabel("Journal entry title")).toHaveValue(TITLE, {
    timeout: 150_000,
  });
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toContainText(MARKER, { timeout: 90_000 });

  // The content was served from IndexedDB while the push was still pending.
  expect(await readPendingSyncCount(page)).toBeGreaterThan(0);

  // Plaintext and the master key are never persisted.
  expect(await storageContains(page, MARKER)).toBe(false);
  expect(await storageContains(page, TITLE)).toBe(false);
  const storageKeys = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
  }));
  // The plaintext master key is never persisted. (An OS-gated encrypted PIN
  // wrap may legitimately exist; that is not the raw key.)
  expect(storageKeys.local).not.toContain("withink_master_key");
  expect(storageKeys.session).not.toContain("withink_master_key");

  // Reconnect: drop the block so the queued edit can drain to the cloud.
  await page.unroute("**/*");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitForCloudSynced(page, [DATE]);
}

test("a durable local write survives a full browser teardown and then drains", async () => {
  test.setTimeout(720_000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "withink-abrupt-"));
  const pushActionId = findServerActionId("saveEntryAction");
  let first: BrowserContext | null = null;
  let second: BrowserContext | null = null;

  try {
    first = await launchPersistent(userDataDir);
    const page = await firstPage(first);
    await createEncryptedAccount(page, "abrupt-close");

    await openEntry(page, DATE);
    await page
      .locator('[aria-label="Journal entry content"]')
      .waitFor({ state: "visible", timeout: 90_000 });

    // Stay offline so the cloud push cannot complete; the only durability is
    // the atomic local transaction.
    await first.setOffline(true);
    await writeEntry(page, { title: TITLE, body: MARKER });

    // The durability boundary: "Saved" appears only after
    // `persistLocalEntryDurably` resolves (all four stores committed).
    await waitForSaved(page);
    const queueKeys = await readLocalStoreKeys(page, "sync_queue");
    expect(queueKeys).toHaveLength(1);
    expect(await readPendingSyncCount(page)).toBe(1);
    const accountId = await readActiveAccountId(page);
    expect(accountId).toBeTruthy();
    // The committed write is under this account's namespace.
    expect(
      queueKeys[0]!.startsWith(`${accountId}${String.fromCharCode(0)}`),
    ).toBe(true);
    // Destroy the ENTIRE browser context immediately — no cloud sync, no
    // waiting. The profile on disk is what a killed browser would leave.
    await first.close();
    first = null;

    // Relaunch the same profile: a new context with the old on-disk storage.
    second = await launchPersistent(userDataDir);
    await expectLocalRecoveryOnlineWithSyncBlocked(second, pushActionId);
  } finally {
    await second?.close().catch(() => {});
    await first?.close().catch(() => {});
    // Best-effort cleanup; the profile may still be locked on Windows.
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* leave it for the OS temp cleaner */
    }
  }
});

test("content typed during active typing survives an abrupt close (pagehide flush)", async () => {
  test.setTimeout(720_000);
  const userDataDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "withink-abrupt-boundary-"),
  );
  const pushActionId = findServerActionId("saveEntryAction");
  let first: BrowserContext | null = null;
  let second: BrowserContext | null = null;
  const baselineTitle = "A page from earlier";
  const lateMarker = "typed but never committed before the close";

  try {
    first = await launchPersistent(userDataDir);
    const page = await firstPage(first);
    await createEncryptedAccount(page, "abrupt-boundary");

    // Establish a committed baseline.
    await openEntry(page, DATE);
    await writeEntry(page, {
      title: baselineTitle,
      body: "an earlier saved line",
    });
    await waitForSaved(page);
    await first.setOffline(true);

    // Type and close well inside BOTH debounce windows (400ms editor snapshot
    // + 1500ms autosave). The pagehide handler must read the live editor and
    // start the durable local write from the newest keystroke.
    const editor = page.locator('[aria-label="Journal entry content"]');
    await editor.click();
    await page.keyboard.type(lateMarker, { delay: 0 });

    // Dispatch pagehide explicitly (the browser fires it on a real close too),
    // then allow only the pagehide flush — not the debounces — to commit.
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide"));
    });
    await page.waitForTimeout(300);
    await first.close();
    first = null;

    second = await launchPersistent(userDataDir);
    const page2 = await firstPage(second);
    await blockPushAction(page2, pushActionId);
    await page2.goto(`/entries/${DATE}`);
    await page2.waitForLoadState("domcontentloaded");
    expect(await unlockIfLocked(page2, DIARY_PASSWORD)).toBe(true);

    // The pagehide flush must have persisted the newest keystrokes locally,
    // without waiting for either debounce and without any network success.
    // The title input mounts empty and is committed by the async editor-load
    // resolution, so assert with a wait (an immediate read races hydration).
    await expect(page2.getByLabel("Journal entry title")).toHaveValue(
      baselineTitle,
      { timeout: 90_000 },
    );
    await expect(
      page2.locator('[aria-label="Journal entry content"]'),
    ).toContainText(lateMarker);
    // The local copy stays encrypted: the marker never appears as plaintext.
    expect(await storageContains(page2, lateMarker)).toBe(false);
  } finally {
    await second?.close().catch(() => {});
    await first?.close().catch(() => {});
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* leave it for the OS temp cleaner */
    }
  }
});
