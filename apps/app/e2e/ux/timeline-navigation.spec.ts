import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
  unlockIfLocked,
  waitForSaved,
  writeEntry,
} from "../helpers/app";

/**
 * The editor's back arrow must return to where the reader came from — the
 * Entries timeline — not always to the dashboard.
 */
test("opening an entry from the timeline returns to the timeline", async ({
  page,
}) => {
  await createEncryptedAccount(page, "nav");
  const date = daysAgoISO(2);

  await openEntry(page, date);
  const title = "A page to return from";
  await writeEntry(page, { title, body: "Turn the page, then come back." });
  await waitForSaved(page);

  // Open the timeline and the entry from it. The navigation drops the
  // in-memory key, so unlock first or the timeline shows ciphertext titles.
  await page.goto("/entries");
  await unlockIfLocked(page);
  const entryLink = page.getByRole("link", { name: title });
  await entryLink.waitFor({ state: "visible", timeout: 60_000 });
  await entryLink.click();
  await expect(page).toHaveURL(new RegExp(`/entries/${date}`));

  // The back arrow is context-aware and returns to the timeline.
  const back = page.getByRole("link", { name: "Back to entries" });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/entries($|[?#])/);
});
