import { expect, test } from "@playwright/test";

import {
  ACCOUNT_PASSWORD,
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  DIARY_PASSWORD,
  expectNoLocalEncryptionProfile,
  openEntry,
  pullCiphertextFingerprints,
  pullServerEntries,
  selectMood,
  signInViaApi,
  storageContains,
  unlockIfLocked,
  waitForCloudSynced,
  writeEntryAndAwaitCloud,
} from "../helpers/app";

/**
 * Phase 4A — the primary disaster-recovery acceptance journey.
 *
 * Proves a user can lose the original device AND forget the original Diary
 * Password, then restore the SAME master key from the one-time Recovery Key on
 * a completely new browser context, and read every earlier entry.
 *
 * Secrets policy: the recovery key lives only in a local variable inside this
 * process. Trace, video and screenshots are disabled for this file so it can
 * never be written to Playwright artifacts. Synthetic journal content only.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const NEW_DIARY_PASSWORD = "recovered-willow-stone";

interface SyntheticEntry {
  date: string;
  title: string;
  body: string;
  /** A distinctive phrase used to prove the decrypted body is present. */
  marker: string;
  mood: "Low" | "Quiet" | "Even" | "Good" | "Radiant";
  moodValue: number;
}

// Three dates, three moods, three lengths. All content is synthetic.
const ENTRIES: SyntheticEntry[] = [
  {
    date: daysAgoISO(1),
    title: "A short note after rain",
    body: "The first canary is a folded paper crane.",
    marker: "folded paper crane",
    mood: "Quiet",
    moodValue: 2,
  },
  {
    date: daysAgoISO(3),
    title: "The afternoon the kettle sang",
    body: "Clouds moved slowly over the hills while the kettle sang. A second canary waited by the window, and the room felt larger than it was.",
    marker: "second canary waited by the window",
    mood: "Even",
    moodValue: 3,
  },
  {
    date: daysAgoISO(7),
    title: "Notes from the far side of the week",
    body: "A third canary arrived with the evening post. I read for an hour, wrote two pages, and let the quiet do its work. Nothing urgent happened, which was the point.",
    marker: "third canary arrived with the evening post",
    mood: "Radiant",
    moodValue: 5,
  },
];

const DATES = ENTRIES.map((entry) => entry.date);

test("new-device recovery: forgotten Diary Password + Recovery Key restores every entry", async ({
  browser,
}) => {
  test.setTimeout(480_000);

  const originalContext = await browser.newContext();
  let freshContext: Awaited<ReturnType<typeof browser.newContext>> | null =
    null;

  try {
    // ---------------------------------------------------------------- device A
    const page = await originalContext.newPage();
    const { email, recoveryKey } = await createEncryptedAccountWithRecoveryKey(
      page,
      "newdevice",
    );

    // Real setup always shows a canonical 32-character key.
    expect(recoveryKey).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){7}$/);

    // The plaintext recovery key is never persisted by the app.
    expect(await storageContains(page, recoveryKey)).toBe(false);

    for (const entry of ENTRIES) {
      // A cold editor load can occasionally stall under suite load; a fresh
      // navigation re-runs the gate. The editor MUST still become visible after
      // at most two attempts — this stabilizes a timing race, it does not
      // weaken the assertion or extend the wait indefinitely.
      let mounted = false;
      for (let attempt = 0; attempt < 2 && !mounted; attempt += 1) {
        await openEntry(page, entry.date);
        mounted = await page
          .locator('[aria-label="Journal entry content"]')
          .waitFor({ state: "visible", timeout: 45_000 })
          .then(() => true)
          .catch(() => false);
        if (!mounted) {
          await page.reload();
          await page.waitForLoadState("domcontentloaded");
          await unlockIfLocked(page);
        }
      }
      expect(mounted, "editor mounts after a cold navigation").toBe(true);
      // Pick the mood before typing so the final autosave carries both.
      await selectMood(page, entry.mood);
      // Write, flush the editor snapshot, and wait for the server write that
      // follows (see `writeEntryAndAwaitCloud`). The bodies are still required
      // to decrypt on the new device below.
      await writeEntryAndAwaitCloud(page, entry);
    }

    await waitForCloudSynced(page, DATES);

    // Read the real server-side ciphertext through the app's own sync API.
    const serverEntries = await pullServerEntries(page, DATES);
    expect(serverEntries).toHaveLength(ENTRIES.length);

    const serverByDate = new Map(
      serverEntries.map((entry) => [entry.date, entry]),
    );
    for (const expected of ENTRIES) {
      const stored = serverByDate.get(expected.date);
      expect(stored, `server entry for ${expected.date}`).toBeTruthy();
      // Mood is the only intentionally-plaintext content field.
      expect(stored!.mood).toBe(expected.moodValue);
      // Titles and bodies must be AES-GCM ciphertext, never plaintext.
      expect(stored!.title).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/i);
      expect(stored!.contentText).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/i);
      expect(stored!.title).not.toContain(expected.title);
      expect(stored!.contentText).not.toContain(expected.marker);
      // No plaintext journal content in browser storage, either.
      expect(await storageContains(page, expected.marker)).toBe(false);
      expect(await storageContains(page, expected.title)).toBe(false);
    }

    // Ciphertext fingerprint recorded before the device is lost.
    const fingerprintsBefore = await pullCiphertextFingerprints(page, DATES);
    expect(Object.keys(fingerprintsBefore).sort()).toEqual([...DATES].sort());

    // Simulated device loss: destroy the entire browser context (cookies,
    // localStorage, sessionStorage, IndexedDB, cache and in-memory state).
    await originalContext.close();

    // ---------------------------------------------------------------- device B
    freshContext = await browser.newContext();
    const fresh = await freshContext.newPage();

    // A real new browser: empty app storage, no encryption profile, no cache.
    await fresh.goto("/login");
    await expectNoLocalEncryptionProfile(fresh);

    // Same account, real authentication, but no original-browser state.
    await signInViaApi(fresh, email, ACCOUNT_PASSWORD);
    await expectNoLocalEncryptionProfile(fresh);

    await fresh.goto("/");
    const passwordGate = fresh.locator("#diary-password");
    await expect(passwordGate).toBeVisible({ timeout: 90_000 });

    // The recovery screen must be reachable while locked and keyless.
    await fresh
      .getByRole("button", { name: "Forgot your Diary Password?" })
      .click();
    const codeInput = fresh.locator("#recovery-code");
    await codeInput.waitFor({ state: "visible", timeout: 30_000 });

    await codeInput.fill(recoveryKey);
    await fresh.locator("#recovery-new-password").fill(NEW_DIARY_PASSWORD);
    await fresh
      .locator("#recovery-new-password-confirm")
      .fill(NEW_DIARY_PASSWORD);

    await fresh.getByRole("button", { name: "Reset Diary Password" }).click();

    // The gate unmounts only after the master key is in memory again.
    await expect(codeInput).toBeHidden({ timeout: 150_000 });

    // No plaintext master key was persisted anywhere.
    const storageKeys = await fresh.evaluate(() => Object.keys(localStorage));
    expect(storageKeys).not.toContain("withink_master_key");

    // --------------------------------------------------- entries decrypt (B)
    let lastTitle = "";
    for (const entry of ENTRIES) {
      // A cold boot must still be unlockable with the NEW Diary Password.
      expect(await openEntry(fresh, entry.date, NEW_DIARY_PASSWORD)).toBe(true);

      await expect(fresh.getByLabel("Journal entry title")).toHaveValue(
        entry.title,
        { timeout: 150_000 },
      );
      await expect(
        fresh.locator('[aria-label="Journal entry content"]'),
      ).toContainText(entry.marker, { timeout: 90_000 });
      await expect(
        fresh
          .getByRole("radiogroup", { name: "Select mood" })
          .getByRole("radio", { name: entry.mood, exact: true }),
      ).toHaveAttribute("aria-checked", "true");

      lastTitle = entry.title;
    }

    // The stored ciphertext is byte-for-byte unchanged by recovery.
    const fingerprintsAfter = await pullCiphertextFingerprints(fresh, DATES);
    expect(fingerprintsAfter).toEqual(fingerprintsBefore);

    // ------------------------------------------- reload + new-password unlock
    await fresh.reload();
    expect(await unlockIfLocked(fresh, NEW_DIARY_PASSWORD)).toBe(true);
    await expect(fresh.getByLabel("Journal entry title")).toHaveValue(
      lastTitle,
      { timeout: 150_000 },
    );

    // The original Diary Password is gone; the new one is the only one.
    await fresh.goto(`/entries/${ENTRIES[0]!.date}`);
    await expect(passwordGate).toBeVisible({ timeout: 90_000 });
    await passwordGate.fill(DIARY_PASSWORD);
    await fresh.getByRole("button", { name: "Unlock diary" }).click();
    await expect(fresh.getByText(/Incorrect Diary Password/i)).toBeVisible({
      timeout: 30_000,
    });
    await expect(passwordGate).toBeVisible();

    await passwordGate.fill(NEW_DIARY_PASSWORD);
    await fresh.getByRole("button", { name: "Unlock diary" }).click();
    await expect(fresh.getByLabel("Journal entry title")).toHaveValue(
      ENTRIES[0]!.title,
      { timeout: 150_000 },
    );
  } finally {
    await freshContext?.close().catch(() => {});
    await originalContext.close().catch(() => {});
  }
});
