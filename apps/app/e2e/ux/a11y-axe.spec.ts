import { expect, test } from "@playwright/test";

import {
  ACCOUNT_PASSWORD,
  daysAgoISO,
  DIARY_PASSWORD,
  openEntry,
  signIn,
  signUp,
  uniqueEmail,
  unlockIfLocked,
} from "../helpers/app";
import { expectNoSeriousA11yViolations } from "../helpers/axe";

/**
 * Batch 6.6 — automated accessibility (axe-core) over representative states.
 *
 * Runs the WCAG 2.0/2.1/2.2 A+AA rule set plus best-practice rules against the
 * real rendered app (real fonts, colors, dialogs). Serious/critical findings
 * fail the test; moderate/minor findings are printed for the batch report.
 */
test.use({ trace: "off", video: "off", screenshot: "off" });

const DOCS_URL = process.env.E2E_DOCS_URL || "http://localhost:3001";

test("marketing pages have no serious automated violations", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const path of [
    "/",
    "/about",
    "/pricing",
    "/faq",
    "/privacy",
    "/terms",
  ]) {
    await page.goto(`${DOCS_URL}${path}`);
    await page.waitForLoadState("networkidle");
    await expectNoSeriousA11yViolations(page, `docs ${path}`);
  }
});

test("first-run, search, editor, settings, and dialogs are accessible", async ({
  page,
}) => {
  test.setTimeout(600_000);

  await page.goto("/register");
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "register");

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "login");

  // Walk to the Diary Password setup without completing it, so the password
  // and one-time Recovery Key states can be audited as rendered.
  const email = uniqueEmail("a11y-axe");
  await signUp(page, email);
  await signIn(page, email, ACCOUNT_PASSWORD);

  const welcome = page.getByText("Your diary stays yours");
  const pwdField = page.locator("#zk-setup-pwd");
  await expect(welcome.or(pwdField)).toBeVisible({ timeout: 120_000 });
  for (let i = 0; i < 30; i++) {
    if (await pwdField.isVisible().catch(() => false)) break;
    if (await welcome.isVisible().catch(() => false)) {
      await page
        .getByRole("button", { name: "Continue to set up" })
        .click()
        .catch(() => {});
    }
    await page.waitForTimeout(1_000);
  }
  await pwdField.waitFor({ state: "visible", timeout: 120_000 });
  await expectNoSeriousA11yViolations(page, "diary-password-setup");

  await pwdField.fill(DIARY_PASSWORD);
  await page.locator("#zk-setup-pwd-conf").fill(DIARY_PASSWORD);
  await page.locator("#zk-recovery-code").waitFor({ timeout: 60_000 });
  await expectNoSeriousA11yViolations(page, "recovery-key");

  await page.locator('label[for="zk-recovery-warning"]').click();
  await page.locator('label[for="zk-setup-warning"]').click();
  await page.getByRole("button", { name: "Create Diary Password" }).click();
  await expect(pwdField).toBeHidden({ timeout: 120_000 });
  const skipPin = page.getByRole("button", { name: "Maybe later" });
  await skipPin
    .waitFor({ state: "visible", timeout: 20_000 })
    .then(() => skipPin.click())
    .catch(() => {});

  // Dashboard shell (sidebar + nav). A full navigation drops the memory-only
  // key, so unlock before auditing the real shell.
  await page.goto("/");
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "dashboard");

  // Journal editor.
  await openEntry(page, daysAgoISO(0));
  await expectNoSeriousA11yViolations(page, "editor");

  // Global search dialog (idle state).
  await page.keyboard.press(
    process.platform === "darwin" ? "Meta+K" : "Control+K",
  );
  await expect(
    page.getByRole("combobox", { name: "Search entries" }),
  ).toBeVisible();
  await expectNoSeriousA11yViolations(page, "search-dialog");
  await page.keyboard.press("Escape");

  // Settings, including the destructive confirmation dialog.
  await page.goto("/settings");
  expect(await unlockIfLocked(page, DIARY_PASSWORD)).toBe(true);
  await page.waitForLoadState("networkidle");
  await expectNoSeriousA11yViolations(page, "settings");

  await page.getByRole("button", { name: "Delete account" }).first().click();
  await expect(
    page.getByRole("heading", { name: /Delete your account/i }),
  ).toBeVisible({ timeout: 30_000 });
  await expectNoSeriousA11yViolations(page, "delete-account-dialog");
});
