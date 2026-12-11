import { createHash } from "node:crypto";
import { expect, type Page } from "@playwright/test";

import { readLocalStoreKeys } from "./db";

/**
 * Shared, deterministic helpers for the Withink browser journeys.
 *
 * Every helper drives the REAL UI through user-visible labels — no auth or
 * crypto bypass. Each test creates its own account (unique email), so tests
 * are independent of execution order and of each other's data.
 */

// Test-only credential for throwaway accounts the suite creates. Not a secret:
// it is a fixed, low-entropy literal used by every E2E run.
export const ACCOUNT_PASSWORD = "e2e-only-account-password";
export const DIARY_PASSWORD = "quiet-river-stone";
const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

export function uniqueEmail(prefix = "e2e"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function localISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function daysAgoISO(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localISO(d);
}

/**
 * Navigate and give React a beat to hydrate. Without this, a click on an
 * auth form can land before hydration and trigger a native GET submit
 * (which appends the password to the URL) instead of the React handler.
 */
async function gotoHydrated(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.waitForLoadState("domcontentloaded");
  await page.waitForTimeout(900);
}

/** Register a fresh account (email verification is off in non-prod). */
export async function signUp(page: Page, email: string): Promise<void> {
  await gotoHydrated(page, "/register");
  await page.getByLabel("Name", { exact: true }).fill("E2E Writer");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(ACCOUNT_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  // The success toast also mentions "check your inbox" — target the card's
  // exact-cased heading, first match.
  await expect(page.getByText("Check your inbox.").first()).toBeVisible({
    timeout: 60_000,
  });
}

/**
 * Sign in an existing account through Better Auth's real sign-in endpoint.
 *
 * `page.request` shares the browser context's cookie jar, so the Set-Cookie
 * lands in the real browser session. This avoids a dev-server hydration race
 * on the login form (which can otherwise submit natively mid-compile); the
 * session itself is genuine — no auth bypass.
 */
export async function signIn(
  page: Page,
  email: string,
  password: string = ACCOUNT_PASSWORD,
): Promise<void> {
  await signInViaApi(page, email, password);
  await page.goto("/");
  await page.waitForLoadState("domcontentloaded");
  await page
    .waitForLoadState("networkidle", { timeout: 15_000 })
    .catch(() => {});
}

/**
 * Sign in through the real login form (no bypass). Waits for the app to land
 * on the authenticated shell so the caller can observe the diary gate.
 */
export async function signInThroughUi(
  page: Page,
  email: string,
  password: string = ACCOUNT_PASSWORD,
): Promise<void> {
  await page.goto("/login");
  await page.waitForLoadState("domcontentloaded");
  // Give React time to hydrate, otherwise a click can submit the form natively.
  await page.waitForTimeout(900);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // A real sign-in redirects to the dashboard; a locked encrypted diary then
  // shows the Diary Password gate. Accept either shell marker.
  await expect(
    page
      .locator("#diary-password")
      .or(page.locator('[aria-label="Journal entry content"]')),
  ).toBeVisible({ timeout: 120_000 });
}

/**
 * Sign in through the real endpoint WITHOUT navigating. Used to establish a
 * genuine account session on a fresh browser so the test can prove the new
 * context still has empty local storage before any app page loads.
 */
export async function signInViaApi(
  page: Page,
  email: string,
  password: string = ACCOUNT_PASSWORD,
): Promise<void> {
  // The dev server can briefly 5xx while it compiles/writes route manifests;
  // retry those (never a 4xx — those are real auth failures).
  let res = await page.request.post(`${BASE_URL}/api/auth/sign-in/email`, {
    data: { email, password },
    headers: { Origin: BASE_URL },
  });
  for (let attempt = 0; attempt < 5 && res.status() >= 500; attempt++) {
    await page.waitForTimeout(1500);
    res = await page.request.post(`${BASE_URL}/api/auth/sign-in/email`, {
      data: { email, password },
      headers: { Origin: BASE_URL },
    });
  }
  if (!res.ok()) {
    throw new Error(
      `Sign in failed (${res.status()}): ${await res.text().catch(() => "")}`,
    );
  }
}

/**
 * Walk the first-run surfaces: privacy welcome → Diary Password setup, using
 * the real client-side encryption setup (no bypass). Optionally returns the
 * one-time recovery key exactly as the setup screen displayed it.
 */
async function runFirstRun(
  page: Page,
  diaryPassword: string,
  captureRecoveryKey: boolean,
): Promise<string | null> {
  // The privacy welcome is timing-dependent (the setup surface can render
  // first while `welcomeSeen` initialises). Accept either, then proceed.
  const welcome = page.getByText("Your diary stays yours");
  const pwdField = page.locator("#zk-setup-pwd");
  await expect(welcome.or(pwdField)).toBeVisible({ timeout: 120_000 });

  // React may not be hydrated the instant the welcome paints; a pre-hydration
  // click on this plain button is a safe no-op, so retry until setup appears.
  for (let i = 0; i < 30; i++) {
    if (await pwdField.isVisible().catch(() => false)) break;
    if (await welcome.isVisible().catch(() => false)) {
      await page
        .getByRole("button", { name: "Continue to set up" })
        .click()
        .catch(() => {});
    }
    await page.waitForTimeout(1000);
  }

  // If the setup form is still on "preparing…", re-enter with a full server
  // render (the shell then carries seeded settings) instead of waiting out a
  // client-only settings fetch that can stall.
  if (!(await pwdField.isVisible().catch(() => false))) {
    await page.reload();
    await page.waitForLoadState("domcontentloaded");
    await page
      .waitForLoadState("networkidle", { timeout: 10_000 })
      .catch(() => {});
  }
  await pwdField.waitFor({ state: "visible", timeout: 120_000 });
  await pwdField.fill(diaryPassword);
  await page
    .locator("#zk-setup-pwd-conf")
    .waitFor({ state: "visible", timeout: 60_000 });
  await page.locator("#zk-setup-pwd-conf").fill(diaryPassword);

  // The recovery key is generated asynchronously; wait for it before ticking
  // the acknowledgement rows (a later re-render would otherwise reset them).
  await page.locator("#zk-recovery-code").waitFor({ timeout: 60_000 });
  const recoveryKey = captureRecoveryKey
    ? ((await page.locator("#zk-recovery-code").textContent())?.trim() ?? "")
    : null;
  if (
    captureRecoveryKey &&
    !/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/.test(recoveryKey ?? "")
  ) {
    throw new Error("Setup did not display a valid recovery key");
  }
  await page.locator('label[for="zk-recovery-warning"]').click();
  await page.locator('label[for="zk-setup-warning"]').click();
  await expect(page.locator("#zk-recovery-warning")).toBeChecked();
  await expect(page.locator("#zk-setup-warning")).toBeChecked();

  await page.getByRole("button", { name: "Create Diary Password" }).click();

  // The setup surface unmounts once the account is encrypted and unlocked.
  await expect(page.locator("#zk-setup-pwd")).toBeHidden({ timeout: 120_000 });

  // An optional "Set a diary PIN" onboarding can overlay the app right after
  // setup. These journeys don't need a PIN, so skip it (still a real UI path).
  const skipPin = page.getByRole("button", { name: "Maybe later" });
  await skipPin
    .waitFor({ state: "visible", timeout: 30_000 })
    .then(() => skipPin.click())
    .catch(() => {});
  // Ensure the overlay is gone before the journey interacts with the editor.
  await expect(page.getByRole("heading", { name: "Set a diary PIN" }))
    .toBeHidden({ timeout: 20_000 })
    .catch(() => {});

  return recoveryKey;
}

/**
 * Complete first-run setup without exposing the recovery key to the caller.
 * Existing journeys use this; recovery journeys use the capture variant.
 */
export async function completeFirstRun(
  page: Page,
  diaryPassword: string = DIARY_PASSWORD,
): Promise<void> {
  await runFirstRun(page, diaryPassword, false);
}

/**
 * Complete first-run setup and return the one-time recovery key. The value is
 * kept in the test process only — never logged, screenshot, or persisted by
 * the test itself.
 */
export async function completeFirstRunWithRecoveryKey(
  page: Page,
  diaryPassword: string = DIARY_PASSWORD,
): Promise<string> {
  const recoveryKey = await runFirstRun(page, diaryPassword, true);
  if (!recoveryKey) throw new Error("Recovery key was not captured");
  return recoveryKey;
}

/**
 * If the Diary Password unlock overlay is showing (a keyless reload), unlock
 * it. Returns true when it had to unlock.
 */
export async function unlockIfLocked(
  page: Page,
  diaryPassword: string = DIARY_PASSWORD,
  timeoutMs = 20_000,
): Promise<boolean> {
  const input = page.locator("#diary-password");
  const appeared = await input
    .waitFor({ state: "visible", timeout: timeoutMs })
    .then(() => true)
    .catch(() => false);
  if (!appeared) return false;
  await input.fill(diaryPassword);
  await page.getByRole("button", { name: "Unlock diary" }).click();
  await expect(input).toBeHidden({ timeout: 120_000 });
  return true;
}

/**
 * Navigate to an entry date and unlock if the gate appears.
 *
 * A full navigation drops the memory-only master key, so an encrypted entry
 * route MUST present the Diary Password gate. Waiting the full 90 s here (the
 * generic helper uses 20 s) absorbs slow hydrations under suite load without
 * racing the editor. The caller then waits for the editor or error panel.
 *
 * Returns true when it had to unlock.
 */
export async function openEntry(
  page: Page,
  date: string,
  diaryPassword: string = DIARY_PASSWORD,
): Promise<boolean> {
  await page.goto(`/entries/${date}`);
  return await unlockIfLocked(page, diaryPassword, 90_000);
}

/** Type a title and body into the real editor. */
export async function writeEntry(
  page: Page,
  { title, body }: { title: string; body: string },
): Promise<void> {
  // The contenteditable only appears once the shell has a DEFINITIVE
  // resolution for the date. Typing before that races the async load commit,
  // which would clear the title/body. Wait for it first.
  const editor = page.locator('[aria-label="Journal entry content"]');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const titleInput = page.getByLabel("Journal entry title");
  await titleInput.fill(title);
  await expect(titleInput).toHaveValue(title);

  await editor.click();
  await page.keyboard.type(body, { delay: 1 });
}

/** Wait until the save readout confirms the entry reached local storage. */
export async function waitForSaved(page: Page): Promise<void> {
  // Only visible feedback counts. The phone-only status strip stays in the DOM
  // (hidden by `sm:hidden`) on desktop, and its sr-only announcement is an
  // identical string — an unfiltered `.first()` could resolve to that hidden
  // node and time out even though the visible readout said "Saved".
  await expect(
    page.getByText(/Saved/).filter({ visible: true }).first(),
  ).toBeVisible({ timeout: 90_000 });
}

/** Create an account, sign in, and complete encryption setup. */
export async function createEncryptedAccount(
  page: Page,
  prefix = "e2e",
  diaryPassword: string = DIARY_PASSWORD,
): Promise<{ email: string }> {
  const email = uniqueEmail(prefix);
  await signUp(page, email);
  await signIn(page, email);
  await completeFirstRun(page, diaryPassword);
  return { email };
}

/**
 * Create an account and return the one-time recovery key shown at setup. The
 * caller must keep it in-process only and never log or persist it.
 */
export async function createEncryptedAccountWithRecoveryKey(
  page: Page,
  prefix = "e2e",
  diaryPassword: string = DIARY_PASSWORD,
): Promise<{ email: string; recoveryKey: string }> {
  const email = uniqueEmail(prefix);
  await signUp(page, email);
  await signIn(page, email);
  const recoveryKey = await completeFirstRunWithRecoveryKey(
    page,
    diaryPassword,
  );
  return { email, recoveryKey };
}

/** Select a mood by its accessible label (Low · Quiet · Even · Good · Radiant). */
export async function selectMood(page: Page, label: string): Promise<void> {
  await page
    .getByRole("radiogroup", { name: "Select mood" })
    .getByRole("radio", { name: label, exact: true })
    .click();
}

/** Read the row count of one `diary_cache` object store (0 when absent). */
export async function readLocalStoreCount(
  page: Page,
  storeName: string,
): Promise<number> {
  return await page.evaluate(async (store) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("diary_cache");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      if (!db.objectStoreNames.contains(store)) return 0;
      return await new Promise<number>((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const count = tx.objectStore(store).count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      });
    } finally {
      db.close();
    }
  }, storeName);
}

/**
 * Read the local push queue length (pending cloud sync items).
 *
 * Pass `accountId` to count only that account's namespace: the store keeps a
 * preserved queue for every account that has signed in on this browser, so an
 * unscoped count would never drain during a switch.
 */
export async function readPendingSyncCount(
  page: Page,
  accountId?: string,
): Promise<number> {
  if (!accountId) return await readLocalStoreCount(page, "sync_queue");
  const prefix = `${accountId}${String.fromCharCode(0)}`;
  const keys = await readLocalStoreKeys(page, "sync_queue");
  return keys.filter((key) => key.startsWith(prefix)).length;
}

/**
 * Wait until every date is confirmed in the cloud through the real
 * authenticated sync API, and the local push queue has drained. Proves a
 * "confirmed cloud synchronization" without reading plaintext.
 */
export async function waitForCloudSynced(
  page: Page,
  dates: string[],
  accountId?: string,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const res = await page.request
          .post(`${BASE_URL}/api/sync/pull`, {
            data: { dates },
            failOnStatusCode: false,
          })
          .catch(() => null);
        if (!res || !res.ok()) return 0;
        const body = await res.json().catch(() => ({ entries: [] }));
        return Array.isArray(body.entries) ? body.entries.length : 0;
      },
      { timeout: 180_000, intervals: [500, 1_000, 2_000, 3_000] },
    )
    .toBe(dates.length);

  await expect
    .poll(() => readPendingSyncCount(page, accountId), { timeout: 60_000 })
    .toBe(0);
}

/**
 * Write an entry and wait until the body has reached the server.
 *
 * The editor snapshots 400ms after the last keystroke and the autosave hook
 * debounces another 1500ms. A hard navigation inside that window can lose the
 * body (the pagehide flush writes to IndexedDB asynchronously and cannot be
 * guaranteed during unload), and an earlier title/mood save can make
 * `waitForSaved` resolve immediately. Blur flushes the snapshot; the poll then
 * waits for the server write that follows. This is synchronization, not a
 * weaker assertion: the caller still verifies the content afterwards.
 */
export async function writeEntryAndAwaitCloud(
  page: Page,
  entry: { date: string; title: string; body: string },
): Promise<void> {
  await writeEntry(page, { title: entry.title, body: entry.body });

  const blurAt = Date.now();
  await page.getByLabel("Journal entry title").click();
  await expect
    .poll(
      async () => {
        const [stored] = await pullServerEntries(page, [entry.date]);
        return stored ? new Date(stored.updatedAt).getTime() : 0;
      },
      { timeout: 30_000, intervals: [500, 1_000, 2_000] },
    )
    .toBeGreaterThan(blurAt + 500);

  await waitForSaved(page);
  await waitForCloudSynced(page, [entry.date]);
}

/**
 * One server entry as returned by the authenticated sync pull.
 */
export interface PulledServerEntry {
  date: string;
  title: string;
  contentHtml: string;
  contentText: string;
  contentJson: string;
  mood: number | null;
  updatedAt: string;
}

/** Pull the raw server entries (ciphertext bodies + plaintext metadata). */
export async function pullServerEntries(
  page: Page,
  dates: string[],
): Promise<PulledServerEntry[]> {
  const res = await page.request.post(`${BASE_URL}/api/sync/pull`, {
    data: { dates },
  });
  if (!res.ok()) {
    throw new Error(`Ciphertext pull failed (${res.status()})`);
  }
  const body = (await res.json()) as { entries?: PulledServerEntry[] };
  return body.entries ?? [];
}

/**
 * SHA-256 fingerprints of the server-held ciphertext for the given dates.
 * Reads only the encrypted wire fields — never plaintext. Used to prove that
 * recovery does not rewrite or corrupt existing entries.
 */
export async function pullCiphertextFingerprints(
  page: Page,
  dates: string[],
): Promise<Record<string, string>> {
  const entries = await pullServerEntries(page, dates);
  const fingerprints: Record<string, string> = {};
  for (const entry of entries) {
    fingerprints[entry.date] = createHash("sha256")
      .update(
        [
          entry.title,
          entry.contentHtml,
          entry.contentText,
          entry.contentJson,
        ].join(" "),
      )
      .digest("hex");
  }
  return fingerprints;
}

/**
 * True when the needle (a synthetic plaintext marker) appears anywhere in
 * localStorage, sessionStorage, or any IndexedDB store. Encrypted journals
 * must never store their plaintext content in browser storage.
 */
export async function storageContains(
  page: Page,
  needle: string,
): Promise<boolean> {
  return await page.evaluate(async (value) => {
    const haystack: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key) haystack.push(`${key}=${localStorage.getItem(key) ?? ""}`);
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const key = sessionStorage.key(i);
      if (key) haystack.push(`${key}=${sessionStorage.getItem(key) ?? ""}`);
    }

    const open = (name: string) =>
      new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(name);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const readAll = (db: IDBDatabase, storeName: string) =>
      new Promise<unknown[]>((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result as unknown[]);
        req.onerror = () => reject(req.error);
      });

    const databases = indexedDB.databases
      ? await indexedDB.databases()
      : [{ name: "diary_cache" }];
    for (const info of databases) {
      if (!info.name) continue;
      const db = await open(info.name);
      try {
        for (const storeName of Array.from(db.objectStoreNames)) {
          haystack.push(
            ...(await readAll(db, storeName)).map((v) => JSON.stringify(v)),
          );
        }
      } finally {
        db.close();
      }
    }

    return haystack.some((entry) => entry.includes(value));
  }, needle);
}

/**
 * Assert a brand-new browser context has no local encryption profile, PIN
 * wrap, cached journal, or prior session state.
 */
export async function expectNoLocalEncryptionProfile(
  page: Page,
): Promise<void> {
  const state = await page.evaluate(async () => {
    const databases = indexedDB.databases
      ? (await indexedDB.databases()).map((info) => info.name)
      : [];
    return {
      localStorageKeys: Object.keys(localStorage),
      sessionStorageKeys: Object.keys(sessionStorage),
      databases,
      cookie: document.cookie,
    };
  });
  // The journal cache itself must not exist on a brand-new browser.
  expect(state.databases).not.toContain("diary_cache");
  // No PIN wrap, cached master key, or local-first hint.
  expect(state.localStorageKeys).not.toContain("withink_encrypted_master_key");
  expect(state.localStorageKeys).not.toContain("withink_master_key");
  expect(state.sessionStorageKeys).not.toContain("withink_master_key");
  expect(state.cookie).not.toContain("withink-zk");
}
