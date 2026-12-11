import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * Privacy invariant: the Memory Instrument ranks an already-decrypted,
 * on-device corpus. Searching must not send journal content anywhere — no AI
 * provider, no analytics payload, no third-party host.
 *
 * The test types a unique marker into a real encrypted entry, runs a real
 * palette search that returns it, and inspects every request made during the
 * search: destinations must stay on-origin (or a pure static-asset allowlist),
 * and no request body may contain the plaintext marker.
 */

const MARKER = "quasarflux-zebra";

const ALLOWED_HOSTS = [
  "localhost",
  "127.0.0.1",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
  "lh3.googleusercontent.com",
];

/** Known model/inference endpoints. Any hit is a hard failure. */
const AI_HOST_PATTERN =
  /(^|\.)(openai\.com|anthropic\.com|generativelanguage\.googleapis\.com|cohere\.ai|mistral\.ai|huggingface\.co|replicate\.com|together\.ai|groq\.com|api\.x\.ai)$/i;

function isAllowedHost(hostname: string): boolean {
  if (ALLOWED_HOSTS.includes(hostname)) return true;
  // R2 media upload/download mirror.
  return hostname.endsWith(".r2.cloudflarestorage.com");
}

interface RecordedRequest {
  url: string;
  method: string;
  postData: string | null;
}

test("palette search sends no journal content or AI requests", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "egress");

  const today = daysAgoISO(0);
  await openEntry(page, today);
  await writeEntry(page, {
    title: `A note about ${MARKER}`,
    body: `Today I wrote the only word that matters: ${MARKER}. It must stay here.`,
  });
  await waitForSaved(page);

  // Record only from here on: account setup and sync are not the subject.
  const requests: RecordedRequest[] = [];
  page.on("request", (request) => {
    requests.push({
      url: request.url(),
      method: request.method(),
      postData: request.postData(),
    });
  });

  await page.getByRole("button", { name: "Search entries" }).first().click();
  const input = page
    .getByRole("dialog")
    .getByLabel("Search entries", { exact: true });
  await input.fill(MARKER);
  await expect(input).toHaveValue(MARKER);

  // The search must actually run and find the entry, otherwise this proves
  // nothing about the search path.
  await expect(
    page.getByRole("option").filter({ hasText: MARKER }).first(),
  ).toBeVisible({ timeout: 60_000 });

  // Give any stray fire-and-forget request a beat to appear.
  await page.waitForTimeout(1_500);

  const external = requests.filter((request) => {
    if (!/^https?:$/.test(new URL(request.url).protocol)) return false;
    return !isAllowedHost(new URL(request.url).hostname);
  });
  expect(external.map((request) => `${request.method} ${request.url}`)).toEqual(
    [],
  );

  const aiRequests = requests.filter((request) =>
    AI_HOST_PATTERN.test(new URL(request.url).hostname),
  );
  expect(aiRequests).toEqual([]);

  const leaked = requests.filter((request) =>
    request.postData?.includes(MARKER),
  );
  expect(leaked.map((request) => request.url)).toEqual([]);
});
