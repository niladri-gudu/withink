import { expect, type Page } from "@playwright/test";

import { daysAgoISO, DIARY_PASSWORD } from "./app";
import { readActiveAccountId, withHarnessDb } from "./db";

/**
 * Test-only fixture provisioning for journeys the UI cannot reach quickly.
 *
 * Everything here runs against the disposable E2E Mongo (guarded by
 * `withHarnessDb`) and signs its payloads with the SAME password-derived
 * master key the browser uses. The app then pulls these entries through its
 * normal sync path and decrypts them locally, so a test exercises real
 * encryption, real revisions, and the real local cache — not a UI bypass.
 *
 * Plan provisioning simulates a webhook that granted a paid tier. That is the
 * supported server state, not a changed entitlement: production limits in
 * `packages/core/plans.ts` are untouched.
 */

const BASE_URL =
  process.env.E2E_BASE_URL ||
  `http://localhost:${process.env.E2E_PORT || 3100}`;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error("Invalid hex length");
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

async function derivePasswordKey(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<CryptoKey> {
  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(password) as unknown as BufferSource,
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );
  return await globalThis.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: hexToBytes(saltHex) as unknown as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
}

async function decryptText(blob: string, key: CryptoKey): Promise<string> {
  const [ivHex, ciphertextHex] = blob.split(":");
  if (!ivHex || !ciphertextHex) throw new Error("Malformed ciphertext");
  const plaintext = await globalThis.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: hexToBytes(ivHex) as unknown as BufferSource,
    },
    key,
    hexToBytes(ciphertextHex) as unknown as BufferSource,
  );
  return decoder.decode(plaintext);
}

async function encryptText(plaintext: string, key: CryptoKey): Promise<string> {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    encoder.encode(plaintext) as unknown as BufferSource,
  );
  return `${bytesToHex(iv)}:${bytesToHex(new Uint8Array(ciphertext))}`;
}

interface EncryptionSettingsRow {
  isClientEncrypted?: boolean;
  encryptionSalt?: string;
  verificationCiphertext?: string;
  kdfIterations?: number;
}

/**
 * Unwraps the account's master key in the test process. The wrap is exactly
 * what the browser stores: PBKDF2(Diary Password, salt) → AES-GCM key that
 * decrypts `verificationCiphertext` into the raw master-key hex.
 */
async function loadMasterKey(
  accountId: string,
  diaryPassword: string,
): Promise<CryptoKey> {
  const row = await withHarnessDb((db) =>
    db
      .collection<EncryptionSettingsRow>("clientencryptionsettings")
      .findOne({ userId: accountId }),
  );
  if (
    !row?.isClientEncrypted ||
    !row.encryptionSalt ||
    !row.verificationCiphertext
  ) {
    throw new Error(
      "Fixture requires a zero-knowledge account with a password wrap",
    );
  }

  const passwordKey = await derivePasswordKey(
    diaryPassword,
    row.encryptionSalt,
    row.kdfIterations ?? 100_000,
  );
  const masterKeyHex = await decryptText(
    row.verificationCiphertext,
    passwordKey,
  );
  return await globalThis.crypto.subtle.importKey(
    "raw",
    hexToBytes(masterKeyHex) as unknown as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
}

/** Simulates a billed subscription row in the isolated harness database. */
export async function provisionPlan(
  page: Page,
  plan: "plus" | "pro",
): Promise<string> {
  const accountId = await readActiveAccountId(page);
  if (!accountId) {
    throw new Error("No active account id; sign in before provisioning");
  }
  await withHarnessDb((db) =>
    db.collection("billingaccounts").updateOne(
      { userId: accountId },
      {
        $set: {
          plan,
          interval: "monthly",
          status: "active",
          dodoCustomerId: `e2e-${accountId}`,
          dodoSubscriptionId: `e2e-${accountId}`,
          currentPeriodEnd: null,
          lastEventAt: null,
        },
        $setOnInsert: { userId: accountId },
      },
      { upsert: true },
    ),
  );
  return accountId;
}

export interface SeedEntry {
  date: string;
  title: string;
  body: string;
  mood?: number;
}

/**
 * Pushes encrypted entries through the real authenticated sync API. Returns
 * the server-assigned dates so callers can assert on them.
 */
export async function seedEncryptedEntries(
  page: Page,
  entries: SeedEntry[],
  diaryPassword: string = DIARY_PASSWORD,
  plan: "plus" | "pro" = "plus",
): Promise<string[]> {
  const accountId = await readActiveAccountId(page);
  if (!accountId) {
    throw new Error("No active account id; sign in before seeding");
  }
  // The tier is the caller's choice: `plus` (90-day window) covers the usual
  // dated fixtures; memory journeys need `pro` for cross-year history. Both
  // simulate a real billed subscription, not a changed entitlement.
  await provisionPlan(page, plan);
  const masterKey = await loadMasterKey(accountId, diaryPassword);
  const today = daysAgoISO(0);

  const payload = await Promise.all(
    entries.map(async (entry) => ({
      date: entry.date,
      today,
      title: await encryptText(entry.title, masterKey),
      mood: entry.mood ?? 3,
      contentHtml: await encryptText(`<p>${entry.body}</p>`, masterKey),
      contentText: await encryptText(entry.body, masterKey),
      contentJson: await encryptText(
        JSON.stringify({
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: entry.body }],
            },
          ],
        }),
        masterKey,
      ),
      wordCount: entry.body.split(/\s+/).filter(Boolean).length,
    })),
  );

  // The wire contract caps a batch at 50; this helper never needs more.
  const response = await page.request.post(`${BASE_URL}/api/sync/push`, {
    data: { entries: payload },
  });
  const bodyText = await response.text();
  expect(
    response.ok(),
    `Seeding push failed (${response.status()}): ${bodyText}`,
  ).toBe(true);

  const result = JSON.parse(bodyText) as {
    saved?: unknown[];
    rejected?: { date: string; reason: string }[];
  };
  expect(result.rejected ?? []).toEqual([]);
  expect(result.saved?.length ?? 0).toBe(entries.length);

  return entries.map((entry) => entry.date);
}
