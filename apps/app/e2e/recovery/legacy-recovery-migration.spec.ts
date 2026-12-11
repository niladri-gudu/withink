import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import {
  ACCOUNT_PASSWORD,
  createEncryptedAccountWithRecoveryKey,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  pullCiphertextFingerprints,
  signInThroughUi,
  storageContains,
  unlockIfLocked,
  waitForCloudSynced,
  writeEntryAndAwaitCloud,
} from "../helpers/app";
import {
  clearLocalProfile,
  clearRecoveryMaterial,
  countDocuments,
  getEncryptionSalt,
  getMasterKeyProofHash,
  readActiveAccountId,
  setMasterKeyProofHash,
  unsetMasterKeyProofHash,
} from "../helpers/db";
import {
  captureServerActionDuring,
  replayServerAction,
} from "../helpers/server-action";

/**
 * Phase 4B.1 — legacy recovery-proof migration.
 *
 * A legacy zero-knowledge account has recovery material but no bound
 * `masterKeyProofHash`. The legacy behavior (the one-time email-code upgrade)
 * proves the dead-end. A *verified* Recovery Key reset must bind the missing
 * proof (compare-and-set), never replace an existing one, and let the same
 * master key reach a brand-new device.
 *
 * Secrets policy: trace/video/screenshots are disabled; the Recovery Key lives
 * only in this process. All journal content is synthetic and never logged.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const NEW_PASSWORD_ONE = "recovered-harbor-light";
const NEW_PASSWORD_TWO = "second-harbor-ember";
const SENTINEL_PROOF = "a".repeat(64);

const ENTRIES = [
  {
    date: daysAgoISO(2),
    title: "A legacy page from the archive",
    body: "The first canary is a brass compass on the sill.",
    marker: "brass compass on the sill",
  },
  {
    date: daysAgoISO(6),
    title: "Notes before the migration",
    body: "A second canary waited beside the lantern while the room went quiet.",
    marker: "second canary waited beside the lantern",
  },
] as const;

const DATES = ENTRIES.map((entry) => entry.date);

async function openRecoveryScreen(page: Page): Promise<void> {
  await expect(page.locator("#diary-password")).toBeVisible({
    timeout: 120_000,
  });
  await page
    .getByRole("button", { name: "Forgot your Diary Password?" })
    .click();
  await page
    .locator("#recovery-code")
    .waitFor({ state: "visible", timeout: 30_000 });
}

async function submitRecovery(
  page: Page,
  recoveryKey: string,
  newPassword: string,
): Promise<void> {
  await page.locator("#recovery-code").fill(recoveryKey);
  await page.locator("#recovery-new-password").fill(newPassword);
  await page.locator("#recovery-new-password-confirm").fill(newPassword);
  await page.getByRole("button", { name: "Reset Diary Password" }).click();
}

async function expectEntriesDecrypt(
  page: Page,
  diaryPassword: string,
): Promise<void> {
  for (const entry of ENTRIES) {
    expect(await openEntry(page, entry.date, diaryPassword)).toBe(true);
    await expect(page.getByLabel("Journal entry title")).toHaveValue(
      entry.title,
      { timeout: 150_000 },
    );
    // Cold editor mounts occasionally stall on the first settings load; a
    // reload re-seeds the shell deterministically (documented in Phase 3).
    const contentLoaded = await expect(
      page.locator('[aria-label="Journal entry content"]'),
    )
      .toContainText(entry.marker, { timeout: 45_000 })
      .then(() => true)
      .catch(async () => {
        await page.reload();
        await page.waitForLoadState("domcontentloaded");
        await unlockIfLocked(page, diaryPassword);
        await expect(
          page.locator('[aria-label="Journal entry content"]'),
        ).toContainText(entry.marker, { timeout: 90_000 });
        return true;
      });
    expect(contentLoaded).toBe(true);
  }
}

/**
 * Creates a modern encrypted account (which binds a proof), writes entries and
 * syncs them, then removes the bound proof so the account behaves as a legacy
 * unbound account. Returns the account identity and the pre-migration
 * ciphertext fingerprints.
 */
async function createLegacyAccount(page: Page, prefix: string) {
  const { email, recoveryKey } = await createEncryptedAccountWithRecoveryKey(
    page,
    prefix,
  );

  for (const entry of ENTRIES) {
    // A cold editor route can occasionally stall on the first settings load
    // (documented in Phase 3); a reload re-seeds the shell deterministically.
    let editorReady = false;
    for (let attempt = 0; attempt < 2 && !editorReady; attempt++) {
      await openEntry(page, entry.date);
      editorReady = await page
        .locator('[aria-label="Journal entry content"]')
        .waitFor({ state: "visible", timeout: 60_000 })
        .then(() => true)
        .catch(() => false);
      if (!editorReady) await page.reload();
    }
    expect(editorReady, `editor for ${entry.date}`).toBe(true);
    await writeEntryAndAwaitCloud(page, entry);
  }
  await waitForCloudSynced(page, DATES);

  const accountId = await readActiveAccountId(page);
  expect(accountId, "active account hint").toBeTruthy();

  const fingerprints = await pullCiphertextFingerprints(page, DATES);
  const originalProof = await getMasterKeyProofHash(accountId!);
  expect(originalProof, "modern setup binds a proof").toBeTruthy();

  await unsetMasterKeyProofHash(accountId!);
  expect(await getMasterKeyProofHash(accountId!)).toBeNull();

  return { email, recoveryKey, accountId: accountId!, fingerprints };
}

test("legacy account binds a missing proof during verified recovery and survives a new device", async ({
  browser,
}) => {
  test.setTimeout(720_000);

  const deviceA: BrowserContext = await browser.newContext();
  let deviceB: BrowserContext | null = null;
  let deviceC: BrowserContext | null = null;

  try {
    // ------------------------------------------------------------ device A
    const pageA = await deviceA.newPage();
    const { email, recoveryKey, accountId, fingerprints } =
      await createLegacyAccount(pageA, "legacy-main");

    // The plaintext Recovery Key is never persisted by the app.
    expect(await storageContains(pageA, recoveryKey)).toBe(false);

    // Legacy behavior: the password still decrypts locally, but the server
    // cannot mint an unlock cookie without a bound proof, so the one-time
    // email-code upgrade is required. (This is the dead-end the fix removes
    // for verified Recovery Key resets.)
    await pageA.reload();
    expect(await unlockIfLocked(pageA, DIARY_PASSWORD)).toBe(true);
    await expect(
      pageA.getByRole("heading", { name: "One-time security upgrade" }),
    ).toBeVisible({ timeout: 60_000 });
    expect(await getMasterKeyProofHash(accountId)).toBeNull();

    // ------------------------------------------------------------ device B
    // A genuinely new browser: real sign-in, no local profile, no unlock cookie.
    deviceB = await browser.newContext();
    const pageB = await deviceB.newPage();
    await signInThroughUi(pageB, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(pageB);
    await submitRecovery(pageB, recoveryKey, NEW_PASSWORD_ONE);

    // The gate unmounts only after the master key is in memory and the proof
    // has been verified/bound server-side.
    await expect(pageB.locator("#recovery-code")).toBeHidden({
      timeout: 180_000,
    });

    // 8. The missing proof is now bound.
    await expect
      .poll(() => getMasterKeyProofHash(accountId), { timeout: 60_000 })
      .not.toBeNull();
    const boundHash = await getMasterKeyProofHash(accountId);

    // 14. Existing entries still decrypt with the recovered master key.
    await expectEntriesDecrypt(pageB, NEW_PASSWORD_ONE);

    // Recovery never rewrites the ciphertext.
    expect(await pullCiphertextFingerprints(pageB, DATES)).toEqual(
      fingerprints,
    );

    // 15. Reload and the new Diary Password still works.
    await pageB.reload();
    expect(await unlockIfLocked(pageB, NEW_PASSWORD_ONE)).toBe(true);
    await expect(pageB.getByLabel("Journal entry title")).toHaveValue(
      ENTRIES[ENTRIES.length - 1]!.title,
      { timeout: 150_000 },
    );

    await deviceA.close();
    await deviceB.close();
    deviceB = null;

    // ------------------------------------------------------------ device C
    // 9. An existing proof is never overwritten. Plant a sentinel proof; a
    //    valid Recovery Key reset must fail verification and leave it intact.
    deviceC = await browser.newContext();
    const pageC = await deviceC.newPage();
    await signInThroughUi(pageC, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(pageC);

    await setMasterKeyProofHash(accountId, SENTINEL_PROOF);
    expect(await getMasterKeyProofHash(accountId)).toBe(SENTINEL_PROOF);

    await submitRecovery(pageC, recoveryKey, NEW_PASSWORD_TWO);
    // Redis is disabled in E2E, so the fail-closed proof limiter reports
    // "Too many attempts" instead of the generic key message. Either way the
    // reset must not overwrite the existing proof.
    await expect(
      pageC.getByText(/That recovery key didn't work|Too many attempts/i),
    ).toBeVisible({ timeout: 60_000 });
    expect(await getMasterKeyProofHash(accountId)).toBe(SENTINEL_PROOF);
    // The ciphertext is untouched by the rejected reset.
    expect(await countDocuments("entries", { userId: accountId })).toBe(
      ENTRIES.length,
    );

    // Restore the genuinely bound proof and retry the verified reset.
    await setMasterKeyProofHash(accountId, boundHash!);
    await submitRecovery(pageC, recoveryKey, NEW_PASSWORD_TWO);
    await expect(pageC.locator("#recovery-code")).toBeHidden({
      timeout: 180_000,
    });
    expect(await getMasterKeyProofHash(accountId)).toBe(boundHash);

    // The recovered entries decrypt, and the newest password survives reload.
    await expectEntriesDecrypt(pageC, NEW_PASSWORD_TWO);
    await pageC.reload();
    expect(await unlockIfLocked(pageC, NEW_PASSWORD_TWO)).toBe(true);
    await expect(pageC.getByLabel("Journal entry title")).toHaveValue(
      ENTRIES[ENTRIES.length - 1]!.title,
      { timeout: 150_000 },
    );
  } finally {
    await deviceC?.close().catch(() => {});
    await deviceB?.close().catch(() => {});
    await deviceA.close().catch(() => {});
  }
});

test("a wrong Recovery Key cannot bind a proof or damage entries", async ({
  browser,
}) => {
  test.setTimeout(480_000);

  const deviceA = await browser.newContext();
  const deviceB = await browser.newContext();
  try {
    const pageA = await deviceA.newPage();
    const { email, accountId } = await createLegacyAccount(
      pageA,
      "legacy-wrong-key",
    );

    const pageB = await deviceB.newPage();
    await signInThroughUi(pageB, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(pageB);

    // Correct shape (32 base32 chars) but the wrong code.
    await submitRecovery(
      pageB,
      "AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA",
      NEW_PASSWORD_ONE,
    );
    await expect(
      pageB.getByText(/That recovery key didn't work\./i),
    ).toBeVisible({ timeout: 60_000 });

    // No proof was bound and nothing was destroyed.
    expect(await getMasterKeyProofHash(accountId)).toBeNull();
    expect(await countDocuments("entries", { userId: accountId })).toBe(
      ENTRIES.length,
    );
  } finally {
    await deviceB.close().catch(() => {});
    await deviceA.close().catch(() => {});
  }
});

test("an unauthenticated caller cannot bind an unlock proof", async ({
  browser,
}) => {
  test.setTimeout(480_000);

  const deviceA = await browser.newContext();
  const anonymous = await browser.newContext();
  try {
    const pageA = await deviceA.newPage();
    const { email, recoveryKey, accountId } = await createLegacyAccount(
      pageA,
      "legacy-unauth",
    );

    const pageB = await deviceA.newPage();
    await signInThroughUi(pageB, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(pageB);

    // Capture the genuine recovery action but block it, so the account stays
    // legacy (unbound) while we hold a well-formed request.
    const captured = await captureServerActionDuring(
      pageB,
      async () => {
        await submitRecovery(pageB, recoveryKey, NEW_PASSWORD_ONE);
      },
      { abort: true },
    );
    expect(await getMasterKeyProofHash(accountId)).toBeNull();

    // Replay from a context with NO session cookie.
    await replayServerAction(anonymous.request, captured);

    // The server refused: no proof bound, entries untouched.
    expect(await getMasterKeyProofHash(accountId)).toBeNull();
    expect(await countDocuments("entries", { userId: accountId })).toBe(
      ENTRIES.length,
    );
  } finally {
    await anonymous.close().catch(() => {});
    await deviceA.close().catch(() => {});
  }
});

test("concurrent proof-binding requests cannot overwrite each other", async ({
  browser,
}) => {
  test.setTimeout(480_000);

  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const { email, recoveryKey, accountId } = await createLegacyAccount(
      page,
      "legacy-concurrent",
    );

    const page2 = await context.newPage();
    await signInThroughUi(page2, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(page2);

    const captured = await captureServerActionDuring(
      page2,
      async () => {
        await submitRecovery(page2, recoveryKey, NEW_PASSWORD_ONE);
      },
      { abort: true },
    );
    expect(await getMasterKeyProofHash(accountId)).toBeNull();
    const saltBefore = await getEncryptionSalt(accountId);

    // Two identical valid requests race. The compare-and-set bind admits one
    // writer; both verify against the winner (same proof here), so the result
    // must be a single stable hash — never a corrupted/overwritten value.
    await Promise.all([
      replayServerAction(page2.request, captured),
      replayServerAction(page2.request, captured),
    ]);

    await expect
      .poll(() => getMasterKeyProofHash(accountId), { timeout: 60_000 })
      .not.toBeNull();
    const hashAfterRace = await getMasterKeyProofHash(accountId);
    // The verified reset rotated the password wrap to the new ciphertext.
    await expect
      .poll(() => getEncryptionSalt(accountId), { timeout: 60_000 })
      .not.toBe(saltBefore);

    // A later valid bind attempt does not change the bound proof.
    await replayServerAction(page2.request, captured);
    expect(await getMasterKeyProofHash(accountId)).toBe(hashAfterRace);

    // The replays bypassed the client, so the cached local profile still holds
    // the pre-rotation wrap. Drop it to force a server-seeded boot with the
    // new wrap, then prove the new Diary Password unlocks the real entries.
    await clearLocalProfile(page2);
    await page2.reload();
    expect(await unlockIfLocked(page2, NEW_PASSWORD_ONE)).toBe(true);
    await expectEntriesDecrypt(page2, NEW_PASSWORD_ONE);
  } finally {
    await context.close().catch(() => {});
  }
});

test("an account without recovery material gets a clear, non-destructive explanation", async ({
  browser,
}) => {
  test.setTimeout(480_000);

  const deviceA = await browser.newContext();
  const deviceB = await browser.newContext();
  try {
    const pageA = await deviceA.newPage();
    const { email, accountId } = await createLegacyAccount(
      pageA,
      "legacy-no-material",
    );
    // Remove the recovery material entirely (simulates an account that never
    // created a Recovery Key).
    await clearRecoveryMaterial(accountId);

    const pageB = await deviceB.newPage();
    await signInThroughUi(pageB, email, ACCOUNT_PASSWORD);
    await openRecoveryScreen(pageB);

    await expect(pageB.getByText(/no recovery key on file/i)).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      pageB.getByRole("button", { name: "Reset Diary Password" }),
    ).toBeDisabled();

    // Nothing was bound or deleted.
    expect(await getMasterKeyProofHash(accountId)).toBeNull();
    expect(await countDocuments("entries", { userId: accountId })).toBe(
      ENTRIES.length,
    );
  } finally {
    await deviceB.close().catch(() => {});
    await deviceA.close().catch(() => {});
  }
});
