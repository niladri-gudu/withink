import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, type Page } from "@playwright/test";

/**
 * axe-core injected into the real browser page.
 *
 * Tags cover WCAG 2.0/2.1/2.2 A + AA plus best-practice rules that catch
 * dialog/listbox naming mistakes. `color-contrast` runs against the real
 * rendered styles, which jsdom cannot evaluate.
 */

const requireFromApp = createRequire(path.join(process.cwd(), "package.json"));

function axePath(): string {
  const resolved = requireFromApp.resolve("axe-core/axe.min.js");
  if (!fs.existsSync(resolved)) {
    throw new Error(`axe-core bundle not found at ${resolved}`);
  }
  return resolved;
}

export interface AxeViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  helpUrl: string;
  nodes: number;
  targets: string[];
  /** First node's HTML/failure detail, for the batch report evidence. */
  html?: string;
  failureSummary?: string;
}

const AXE_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
  "best-practice",
];

/** Runs axe and returns every violation, newest API shape normalized. */
export async function analyzeA11y(page: Page): Promise<AxeViolationSummary[]> {
  await page.addScriptTag({ path: axePath() });
  return await page.evaluate(async (tags) => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            context: Document,
            options: unknown,
          ) => Promise<{
            violations: Array<{
              id: string;
              impact: string | null;
              help: string;
              helpUrl: string;
              nodes: Array<{
                target: string[];
                html?: string;
                failureSummary?: string;
              }>;
            }>;
          }>;
        };
      }
    ).axe;
    const results = await axe.run(document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations"],
    });
    return results.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      helpUrl: violation.helpUrl,
      nodes: violation.nodes.length,
      targets: violation.nodes.slice(0, 4).map((node) => node.target.join(" ")),
      html: violation.nodes[0]?.html,
      failureSummary: violation.nodes[0]?.failureSummary,
    }));
  }, AXE_TAGS);
}

/**
 * Asserts there are no serious/critical violations and reports every finding
 * (including moderate/minor) in the test output for the batch report. Nothing
 * is filtered out of the analysis itself.
 */
export async function expectNoSeriousA11yViolations(
  page: Page,
  label: string,
): Promise<AxeViolationSummary[]> {
  const violations = await analyzeA11y(page);
  const blocking = violations.filter(
    (violation) =>
      violation.impact === "critical" || violation.impact === "serious",
  );
  console.log(
    `[axe] ${label}: ${violations.length} violation(s)` +
      (violations.length
        ? `\n${violations
            .map(
              (violation) =>
                `  - ${violation.impact ?? "n/a"} ${violation.id}: ${violation.help} (${violation.nodes} node(s)) ${violation.targets.join(" | ")}` +
                (violation.html ? `\n    html: ${violation.html}` : "") +
                (violation.failureSummary
                  ? `\n    detail: ${violation.failureSummary.replace(/\n/g, " ")}`
                  : ""),
            )
            .join("\n")}`
        : ""),
  );
  expect(
    blocking,
    `${label} has serious/critical accessibility violations`,
  ).toEqual([]);
  return violations;
}
