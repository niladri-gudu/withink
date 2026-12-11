import { expect, test, type Route } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
  waitForCloudSynced,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Journey 4 — the most important safety test. A real ciphertext corruption in
 * the local store must produce a recoverable error, must NOT mount a writable
 * editor, must NOT autosave/overwrite, and must NOT enqueue a cloud push.
 *
 * Local records are account-scoped (`<accountId>\0<date>`), so this corrupts
 * every encrypted document in the fresh per-test database rather than assuming
 * a key shape. The web sync path uses server actions, so those are blocked on
 * reopen to keep the intact cloud copy from healing the corruption.
 */
test("corrupted ciphertext is shown as an error and never overwritten", async ({
  page,
}) => {
  await createEncryptedAccount(page, "corrupt");
  const date = daysAgoISO(0);

  await openEntry(page, date);
  await writeEntry(page, {
    title: "Fragile ciphertext",
    body: "If this breaks, keep it — do not replace it.",
  });
  await waitForSaved(page);
  // Let the push settle so the local sync index matches the server and a
  // reopen has no reason to re-fetch.
  await waitForCloudSynced(page, [date]);

  // Leave the editor first so it has no in-memory copy to re-save on unload.
  await page.goto("/entries");

  const corrupted = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("diary_cache");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const rows = await new Promise<
        Array<{ key: IDBValidKey; value: string }>
      >((resolve, reject) => {
        const tx = db.transaction("document_cache", "readonly");
        const out: Array<{ key: IDBValidKey; value: string }> = [];
        const req = tx.objectStore("document_cache").openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            out.push({ key: cursor.primaryKey, value: cursor.value as string });
            cursor.continue();
          } else {
            resolve(out);
          }
        };
        req.onerror = () => reject(req.error);
      });
      if (rows.length === 0) return { ok: false, broken: [] as string[] };

      const broken: string[] = [];
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("document_cache", "readwrite");
        const store = tx.objectStore("document_cache");
        for (const row of rows) {
          const mid = Math.floor(row.value.length / 2);
          const swap = row.value[mid] === "A" ? "B" : "A";
          const next =
            row.value.slice(0, mid) + swap + row.value.slice(mid + 1);
          store.put(next, row.key);
          broken.push(next);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return { ok: true, broken };
    } finally {
      db.close();
    }
  });

  expect(corrupted.ok, "expected a local encrypted document to corrupt").toBe(
    true,
  );

  // Prevent the intact cloud copy from healing the corruption before the
  // editor reads it. `**/api/sync/**` covers the HTTP API; the web app's sync
  // and save server actions POST to the *current route*, which is `/entries`
  // (the page the browser left) as well as `/entries/<date>`. Both exact
  // shapes must be blocked: `**/entries/**` alone does not match `/entries`,
  // so the unlock pull could win the race and restore the intact document.
  await page.route("**/api/sync/**", (route) => route.abort("failed"));
  const blockEntryAction = async (route: Route) => {
    if (route.request().method() === "POST") {
      await route.abort("failed");
      return;
    }
    await route.continue();
  };
  await page.route("**/entries", blockEntryAction);
  await page.route("**/entries/**", blockEntryAction);

  // Reopen → unlock → the resolver must refuse to mount a writable editor.
  await page.goto(`/entries/${date}`);
  await unlockIfLocked(page);

  // Either an explicit decryption error or an unreachable-server error is
  // acceptable: both mean the entry was NOT mounted as a writable blank page.
  await expect(
    page.getByText(
      /This entry couldn't be opened|This page couldn't be loaded/,
    ),
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Journal entry title")).toBeDisabled();
  await expect(
    page.locator('[aria-label="Journal entry content"]'),
  ).toHaveCount(0);

  // Give autosave every chance to wrongly fire, then prove nothing changed.
  await page.waitForTimeout(4000);

  const after = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("diary_cache");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const values = await new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction("document_cache", "readonly");
        const g = tx.objectStore("document_cache").getAll();
        g.onsuccess = () => resolve(g.result as string[]);
        g.onerror = () => reject(g.error);
      });
      const queued = await new Promise<number>((resolve, reject) => {
        const tx = db.transaction("sync_queue", "readonly");
        const count = tx.objectStore("sync_queue").count();
        count.onsuccess = () => resolve(count.result);
        count.onerror = () => reject(count.error);
      });
      return { values, queued };
    } finally {
      db.close();
    }
  });

  // Any local copy that remains is still the corrupt bytes — never overwritten
  // with a blank or re-encrypted document. (The recovery path may drop a
  // corrupt copy it cannot read rather than keep it; that is not an overwrite.)
  for (const value of after.values) {
    expect(corrupted.broken).toContain(value);
  }
  // Nothing was enqueued to push to the cloud.
  expect(after.queued).toBe(0);
});
