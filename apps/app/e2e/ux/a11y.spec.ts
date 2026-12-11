import { expect, test } from "@playwright/test";

import {
  createEncryptedAccount,
  daysAgoISO,
  openEntry,
} from "../helpers/app";

/**
 * F-10 — targeted keyboard/focus checks for the verified accessibility
 * findings. Text inputs always match `:focus-visible`, so a programmatic focus
 * is a faithful check that the visible focus ring actually renders.
 */
test("the editor title exposes a visible keyboard focus indicator", async ({
  page,
}) => {
  test.setTimeout(300_000);

  await createEncryptedAccount(page, "a11y-focus");
  await openEntry(page, daysAgoISO(0));
  const title = page.getByLabel("Journal entry title");
  await title.waitFor({ state: "visible", timeout: 90_000 });

  // Move focus with the keyboard, so :focus-visible is genuinely engaged.
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  for (let step = 0; step < 60; step += 1) {
    await page.keyboard.press("Tab");
    const focusedLabel = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    if (focusedLabel === "Journal entry title") break;
  }
  await expect(title).toBeFocused();

  const indicator = await title.evaluate((element) => {
    const styles = getComputedStyle(element);
    return {
      focusVisible: element.matches(":focus-visible"),
      boxShadow: styles.boxShadow,
      outlineWidth: styles.outlineWidth,
      outlineStyle: styles.outlineStyle,
    };
  });

  expect(indicator.focusVisible).toBe(true);
  // A visible indicator is either a non-transparent box-shadow layer (the
  // Tailwind ring) or a real outline. Transparent placeholder layers are not
  // indicators.
  const hasRing = indicator.boxShadow
    .split(/,(?![^(]*\))/)
    .some(
      (layer) =>
        !/rgba\(0,\s*0,\s*0,\s*0\)|transparent/i.test(layer) &&
        /\d+(?:\.\d+)?px/.test(layer),
    );
  const hasOutline =
    indicator.outlineStyle !== "none" && parseFloat(indicator.outlineWidth) > 0;
  expect(hasRing || hasOutline).toBe(true);
});
