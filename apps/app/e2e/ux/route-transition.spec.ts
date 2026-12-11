import { expect, test, type Page } from "@playwright/test";

import { createEncryptedAccount } from "../helpers/app";

/**
 * The route-settle contract: every authenticated, non-fullscreen client
 * navigation replays one restrained fade-and-rise on `[data-slot=route-canvas]`,
 * and reduced motion skips it outright. Behaviour is asserted by sampling
 * computed opacity through a real navigation, so a dead class name cannot pass
 * this test.
 */

test.use({ reducedMotion: "no-preference" });
test.setTimeout(240_000);

function sampleCanvasOpacity(page: Page, ms = 1200) {
  return page.evaluate(async (duration) => {
    const el = document.querySelector('[data-slot="route-canvas"]');
    const samples: number[] = [];
    if (!el) return samples;
    const started = performance.now();
    while (performance.now() - started < duration) {
      samples.push(Number(getComputedStyle(el).opacity));
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    return samples;
  }, ms);
}

test("client navigation settles, and reduced motion skips it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await createEncryptedAccount(page, "settle");
  await page.waitForTimeout(600);

  const normal = sampleCanvasOpacity(page);
  await page.getByRole("link", { name: "Insights", exact: true }).click();
  await page.waitForURL(/\/insights/, { timeout: 60_000 });
  const normalSamples = await normal;
  expect(normalSamples.some((value) => value > 0 && value < 1)).toBeTruthy();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(400);

  const reduced = sampleCanvasOpacity(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.waitForURL(/\/settings/, { timeout: 60_000 });
  const reducedSamples = await reduced;
  expect(reducedSamples.every((value) => value === 1)).toBeTruthy();
});
