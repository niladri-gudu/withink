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
 * CORE-06 / CORE-11 / CORE-13 / CORE-15: reading mode is the same editor made
 * non-editable; print/copy/Markdown work from the decrypted page; shortcuts
 * are discoverable; focus mode survives navigation and reload; a mood clears.
 */
test("a page can be read, copied, exported, printed, and kept in focus mode", async ({
  page,
  context,
}) => {
  test.setTimeout(420_000);

  // Capture window.print before any app script runs.
  await page.addInitScript(() => {
    const target = window as unknown as {
      print: () => void;
      __withinkPrinted?: boolean;
    };
    target.print = () => {
      target.__withinkPrinted = true;
    };
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  await createEncryptedAccount(page, "read");

  const date = daysAgoISO(0);
  const title = "A readable page";
  const body = "Reading should never risk changing the words.";
  await openEntry(page, date);

  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await writeEntry(page, { title, body });
  await waitForSaved(page);

  // ---- Reading mode ------------------------------------------------------
  await page.getByRole("button", { name: "Read this page" }).click();
  await expect(editor).toHaveAttribute("contenteditable", "false");
  await expect(
    page.getByRole("toolbar", { name: "Formatting options" }),
  ).toBeHidden();

  await editor.click();
  await page.keyboard.type(" MUST NOT APPEAR");
  await expect(editor).not.toContainText("MUST NOT APPEAR");
  await expect(
    page.locator('input[aria-label="Journal entry title"]:visible'),
  ).toHaveValue(title);

  await page.getByRole("button", { name: "Edit this page" }).click();
  await expect(editor).toHaveAttribute("contenteditable", "true");
  await editor.click();
  await page.keyboard.type(" And returning is easy.");
  await waitForSaved(page);
  await expect(editor).toContainText("returning is easy");

  // ---- Mood clear --------------------------------------------------------
  const good = page.getByRole("radio", { name: "Good" });
  await good.click();
  await waitForSaved(page);
  await page.getByRole("button", { name: "Clear mood" }).click();
  await waitForSaved(page);
  await expect(good).toHaveAttribute("aria-checked", "false");

  // ---- Shortcut help -----------------------------------------------------
  await page.keyboard.press("Control+/");
  const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(shortcuts).toBeVisible();
  await expect(shortcuts.getByText("Bold")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeHidden();

  // ---- Focus mode persists across a remount ------------------------------
  const enterFocus = page.getByRole("button", { name: "Enter focus mode" });
  await enterFocus.click();
  // The floating toolbar also carries an exit button; the header one is first.
  const exitFocus = page
    .getByRole("button", { name: "Exit focus mode" })
    .first();
  await expect(exitFocus).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Previous day" }).click();
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(
    page.getByRole("button", { name: "Exit focus mode" }).first(),
  ).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Next day" }).click();
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(editor).toContainText("returning is easy");

  // ---- Page actions ------------------------------------------------------
  await page.getByRole("button", { name: "Page actions" }).click();
  await page.getByRole("button", { name: "Copy entry" }).click();
  await expect(page.getByText("Entry copied")).toBeVisible();
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).toContain("# A readable page");
  expect(clipboard).toContain("returning is easy");

  await page.getByRole("button", { name: "Page actions" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export as Markdown" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`withink-${date}.md`);

  await page.getByRole("button", { name: "Page actions" }).click();
  await page.getByRole("button", { name: "Print" }).click();
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __withinkPrinted?: boolean })
              .__withinkPrinted,
        ),
      { timeout: 10_000 },
    )
    .toBe(true);

  // ---- Zen survives a reload (keyless, then unlocked) --------------------
  await page.reload();
  await unlockIfLocked(page);
  await editor.waitFor({ state: "visible", timeout: 90_000 });
  await expect(
    page.getByRole("button", { name: "Exit focus mode" }).first(),
  ).toHaveAttribute("aria-pressed", "true");
});

test("an empty page offers no reading mode and no copy actions", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "emptyread");
  const date = daysAgoISO(2);
  await openEntry(page, date);

  const editor = page.locator('[aria-label="Journal entry content"]:visible');
  await editor.waitFor({ state: "visible", timeout: 90_000 });

  await expect(
    page.getByRole("button", { name: "Read this page" }),
  ).toBeHidden();

  await page.getByRole("button", { name: "Page actions" }).click();
  await expect(page.getByRole("button", { name: "Print" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy entry" })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Export as Markdown" }),
  ).toBeDisabled();
  await expect(page.getByText(/this page is empty/i)).toBeVisible();
});
