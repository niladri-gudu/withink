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
 * An empty day must mount a valid, writable ProseMirror editor (the canonical
 * empty document, not `{}`), accept text, save, and reload intact.
 */
test("an empty day mounts a valid editor, saves, and reloads", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  await createEncryptedAccount(page, "empty");

  // Yesterday is empty for a brand-new account (within the backfill window).
  const date = daysAgoISO(2);
  await openEntry(page, date);

  const editor = page.locator('[aria-label="Journal entry content"]');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  const title = "The first blank page";
  await writeEntry(page, {
    title,
    body: "An empty day becomes a written one.",
  });
  await waitForSaved(page);

  await page.reload();
  await unlockIfLocked(page);

  await expect(page.getByLabel("Journal entry title")).toHaveValue(title);
  await expect(editor).toContainText("becomes a written one");

  expect(errors.join("\n")).not.toContain("Unknown node type");
});
