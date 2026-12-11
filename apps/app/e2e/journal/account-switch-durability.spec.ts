import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  pullServerEntries,
  readPendingSyncCount,
  signInThroughUi,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";
import {
  clearLocalProfile,
  readActiveAccountId,
  readLocalStoreKeys,
} from "../helpers/db";

/**
 * Phase 4B.1 — account switching with an unsynced encrypted queue.
 *
 * Journal stores are namespaced by account. Switching accounts (signing in as
 * another account through the real login UI) must activate the new namespace
 * without discarding the outgoing account's encrypted rows or pending queue.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const A_DATE = daysAgoISO(2);
const B_DATE = daysAgoISO(4);
const A_TITLE = "Account A pending page";
const A_MARKER = "the amber notebook on account A's desk";
const B_TITLE = "Account B own page";
const B_MARKER = "the blue lantern on account B's shelf";

const SCOPE_SEP = "\u0000";

const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

function scopedKey(accountId: string, date: string): string {
  // Account-scoped IndexedDB keys are `<accountId>\0<date>`.
  return `${accountId}${SCOPE_SEP}${date}`;
}

async function switchAccount(
  page: Page,
  email: string,
  expectedAccountId: string,
): Promise<void> {
  // A full navigation to /login intentionally drops the in-memory master key,
  // modelling a genuine account switch rather than an in-app refresh.
  await signInThroughUi(page, email);
  // The real form must actually replace the server session before we assert
  // anything about the local profile.
  const session = await page.request
    .get(`${BASE_URL}/api/auth/get-session`)
    .then((res) => res.json())
    .catch(() => null);
  expect(session?.user?.email, "server session after switch").toBe(email);
  // Re-boot from the server immediately so the new session's profile and
  // `withink-zk` hint are authoritative (the soft navigation after login can
  // briefly reuse the previous account's cached RSC payload).
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
  await expect
    .poll(() => readActiveAccountId(page), { timeout: 120_000 })
    .toBe(expectedAccountId);
}

test("switching accounts preserves the outgoing pending queue and isolates both journals", async ({
  browser,
}) => {
  test.setTimeout(720_000);

  // Account B is created first in its own isolated browser.
  const bSetup: BrowserContext = await browser.newContext();
  let accountA: BrowserContext | null = null;
  let verifyB: BrowserContext | null = null;
  try {
    const bPage = await bSetup.newPage();
    const { email: bEmail } = await createEncryptedAccount(bPage, "switch-b");
    const bAccountId = await readActiveAccountId(bPage);
    expect(bAccountId).toBeTruthy();
    await bSetup.close();

    // ------------------------------------------------------------- account A
    accountA = await browser.newContext();
    const page = await accountA.newPage();
    const { email: aEmail } = await createEncryptedAccount(page, "switch-a");
    const aAccountId = await readActiveAccountId(page);
    expect(aAccountId).toBeTruthy();

    // Load the editor online, then disconnect and queue an encrypted edit. The
    // cloud push cannot complete, so the queue item stays pending.
    await openEntry(page, A_DATE);
    await page
      .locator('[aria-label="Journal entry content"]')
      .waitFor({ state: "visible", timeout: 90_000 });
    await accountA.setOffline(true);
    await writeEntry(page, { title: A_TITLE, body: A_MARKER });
    await waitForSaved(page);
    await expect
      .poll(() => readPendingSyncCount(page), { timeout: 90_000 })
      .toBeGreaterThan(0);

    // 4. The queue belongs to account A.
    const keysWhileA = await readLocalStoreKeys(page, "sync_queue");
    expect(keysWhileA).toContain(scopedKey(aAccountId!, A_DATE));
    expect(
      keysWhileA.every((key) => key.startsWith(`${aAccountId!}${SCOPE_SEP}`)),
    ).toBe(true);

    // ------------------------------------------------------------- account B
    await accountA.setOffline(false);
    await switchAccount(page, bEmail!, bAccountId!);

    // 6. A's encrypted pending queue survived the switch untouched.
    const keysWhileB = await readLocalStoreKeys(page, "sync_queue");
    expect(keysWhileB).toContain(scopedKey(aAccountId!, A_DATE));
    expect(keysWhileB).not.toContain(scopedKey(bAccountId!, A_DATE));

    // 7. B cannot read A's journal: the date is blank for B.
    expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
    await openEntry(page, A_DATE, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue("", {
      timeout: 120_000,
    });

    // 8+9. B writes its own entry; its queue uses B's namespace.
    await openEntry(page, B_DATE, DIARY_PASSWORD);
    await page
      .locator('[aria-label="Journal entry content"]')
      .waitFor({ state: "visible", timeout: 90_000 });
    await accountA.setOffline(true);
    await writeEntry(page, { title: B_TITLE, body: B_MARKER });
    await waitForSaved(page);
    await expect
      .poll(() => readPendingSyncCount(page), { timeout: 90_000 })
      .toBeGreaterThan(0);

    const keysWithBoth = await readLocalStoreKeys(page, "sync_queue");
    expect(keysWithBoth).toContain(scopedKey(bAccountId!, B_DATE));
    // Account A's pending page is still there, still in A's namespace.
    expect(keysWithBoth).toContain(scopedKey(aAccountId!, A_DATE));

    // Reconnect so B's edit reaches B's own server account.
    await accountA.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await waitForCloudSynced(page, [B_DATE], bAccountId!);

    // ------------------------------------------------------- switch back to A
    await switchAccount(page, aEmail!, aAccountId!);

    // 11. A's original pending entry is still available and decryptable.
    await expect(page.locator("#diary-password")).toBeVisible({
      timeout: 120_000,
    });
    expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
    await openEntry(page, A_DATE, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(A_TITLE, {
      timeout: 150_000,
    });
    await expect(
      page.locator('[aria-label="Journal entry content"]'),
    ).toContainText(A_MARKER);

    // 13+14. A's queued edit drains to A's server account.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await waitForCloudSynced(page, [A_DATE], aAccountId!);
    const aServer = await pullServerEntries(page, [A_DATE, B_DATE]);
    // A's pull sees its own date only — never B's entry.
    expect(aServer.map((entry) => entry.date)).toEqual([A_DATE]);
    // Server content is ciphertext, never the synthetic plaintext.
    expect(aServer[0]!.title).not.toContain(A_TITLE);
    expect(aServer[0]!.contentText).not.toContain(A_MARKER);

    // 15. A fresh B device proves B's entry landed under B, not A.
    verifyB = await browser.newContext();
    const bVerifyPage = await verifyB.newPage();
    await signInThroughUi(bVerifyPage, bEmail!);
    expect(await unlockIfLocked(bVerifyPage, DIARY_PASSWORD)).toBe(true);
    await openEntry(bVerifyPage, B_DATE, DIARY_PASSWORD);
    await expect(bVerifyPage.getByLabel("Journal entry title")).toHaveValue(
      B_TITLE,
      { timeout: 150_000 },
    );
    await openEntry(bVerifyPage, A_DATE, DIARY_PASSWORD);
    await expect(bVerifyPage.getByLabel("Journal entry title")).toHaveValue(
      "",
      { timeout: 120_000 },
    );
  } finally {
    await verifyB?.close().catch(() => {});
    await accountA?.close().catch(() => {});
  }
});

test("a cancelled switch, a missing local profile, and a stale account hint all fail safe", async ({
  browser,
}) => {
  test.setTimeout(600_000);

  const bSetup = await browser.newContext();
  const context = await browser.newContext();
  try {
    const bPage = await bSetup.newPage();
    const { email: bEmail } = await createEncryptedAccount(
      bPage,
      "switch-fail-b",
    );
    await bSetup.close();

    const page = await context.newPage();
    const { email: aEmail } = await createEncryptedAccount(
      page,
      "switch-fail-a",
    );
    const aAccountId = await readActiveAccountId(page);
    expect(aAccountId).toBeTruthy();

    await openEntry(page, A_DATE);
    await writeEntry(page, { title: A_TITLE, body: A_MARKER });
    await waitForSaved(page);
    await waitForCloudSynced(page, [A_DATE]);

    // 1. A cancelled switch: wrong credentials on the real login form leave the
    //    current session and local journal untouched.
    await page.goto("/login");
    await page.waitForLoadState("domcontentloaded");
    await page.waitForTimeout(900);
    await page.getByLabel("Email", { exact: true }).fill(bEmail!);
    await page
      .getByLabel("Password", { exact: true })
      .fill("Wrong-Password-123");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByText(/Email or password is incorrect/i).first(),
    ).toBeVisible({ timeout: 30_000 });

    await page.goto("/");
    expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
    expect(await readActiveAccountId(page)).toBe(aAccountId);
    await openEntry(page, A_DATE, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(A_TITLE, {
      timeout: 150_000,
    });

    // 2. Missing cached encryption profile: the shell falls back to the
    //    server-seeded boot instead of showing stale/foreign data.
    await clearLocalProfile(page);
    await page.reload();
    expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
    await openEntry(page, A_DATE, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(A_TITLE, {
      timeout: 150_000,
    });

    // 3. Stale active-account hint: a bogus scope id must self-heal to the real
    //    account and never expose another namespace.
    await page.evaluate(() => {
      window.localStorage.setItem("withink-active-account", "0".repeat(24));
    });
    await page.reload();
    await expect
      .poll(() => readActiveAccountId(page), { timeout: 120_000 })
      .toBe(aAccountId);
    expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
    await openEntry(page, A_DATE, DIARY_PASSWORD);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(A_TITLE, {
      timeout: 150_000,
    });

    // The account email is only used for the cancelled sign-in above.
    expect(aEmail).toBeTruthy();
  } finally {
    await context.close().catch(() => {});
  }
});
