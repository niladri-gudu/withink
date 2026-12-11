import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Batch 0 trust alignment — source-level guards.
 *
 * These tests do not render pages. They fail if a public claim that the audit
 * found contradicted by the shipped product is reintroduced: analytics,
 * recovery-key wording, the Free backup / paid sync split, appearance
 * entitlements, or the legal-page markup.
 */

// Vitest runs with apps/app as the working directory (see vitest.config.ts),
// matching the CWD-relative reads in appearance/catalog.test.ts.
const read = (relativePath: string) =>
  readFileSync(`${process.cwd()}/${relativePath}`, "utf8");

const docs = {
  landing: read("../docs/src/components/landing-page-content.tsx"),
  faq: read("../docs/src/app/faq/page.tsx"),
  privacy: read("../docs/src/app/privacy/page.tsx"),
  terms: read("../docs/src/app/terms/page.tsx"),
  about: read("../docs/src/app/about/page.tsx"),
  pricing: read("../docs/src/app/pricing/page.tsx"),
};

const app = {
  layout: read("src/app/layout.tsx"),
  nextConfig: read("next.config.ts"),
  welcome: read("src/features/app-shell/components/app-shell.tsx"),
  upgradeDialog: read("src/features/billing/components/upgrade-dialog.tsx"),
  syncCard: read("src/features/journal/components/sync-status-card.tsx"),
};

describe("trust copy — analytics", () => {
  it("loads no Google Analytics or ad tracker in the app", () => {
    for (const source of [app.layout, app.nextConfig]) {
      expect(source).not.toMatch(
        /googletagmanager|google-analytics|gtag\(|G-P4ZY1SLYJD/i,
      );
    }
  });

  it("no longer claims that only two functional cookies exist", () => {
    expect(docs.landing).not.toMatch(/two\s+functional\s+cookies\s+only/i);
    expect(docs.privacy).not.toMatch(/two\s+functional\s+cookies\s+only/i);
  });
});

describe("trust copy — recovery key", () => {
  it("never denies that a recovery key exists or that the password can be reset", () => {
    const forbidden = [
      /no master key, no recovery key/i,
      /there is no reset/i,
      /no reset, backup, or recovery key/i,
      /cannot be recovered — by you or by us/i,
      /there is no reset for it/i,
    ];

    for (const source of [...Object.values(docs), app.welcome]) {
      for (const pattern of forbidden) {
        expect(source).not.toMatch(pattern);
      }
    }
  });

  it("states that the user holds the recovery key", () => {
    expect(docs.landing).toMatch(/we hold\s+no recovery key — you hold one/i);
    expect(docs.faq).toMatch(/You reset it with your recovery key/i);
    expect(docs.privacy).toMatch(/we hold no recovery key — you hold one/i);
    expect(app.welcome).toMatch(/We hold no recovery key — you do/i);
  });
});

describe("trust copy — backup and devices", () => {
  it("says every plan includes automatic encrypted cloud backup", () => {
    expect(docs.landing).toMatch(
      /Every plan includes\s+automatic encrypted cloud backup/i,
    );
    expect(docs.pricing).toMatch(
      /Every plan includes automatic encrypted cloud backup/i,
    );
    expect(docs.faq).toMatch(
      /Every plan includes automatic encrypted cloud backup/i,
    );
  });

  it("does not sell backup as a paid-only feature", () => {
    expect(docs.pricing).not.toMatch(/Paid plans add cloud sync and backup/i);
  });

  it("describes Free as one signed-in session and paid as more sessions", () => {
    expect(app.syncCard).toMatch(/one signed-in session/i);
    expect(app.syncCard).toMatch(/Synced across up to/i);
    // The cap is a best-effort soft-kick; never claim durable devices.
    expect(app.syncCard).not.toMatch(/durable device|device registry/i);
  });
});

describe("trust copy — appearance entitlements", () => {
  it("names Dusk as a Pro sky", () => {
    expect(app.upgradeDialog).toMatch(/Dusk arrives with Pro/i);
    expect(app.upgradeDialog).not.toMatch(/every curated sky/i);
  });

  it("names the Pro journal and interface faces exactly", () => {
    expect(app.upgradeDialog).toMatch(/four reading faces/i);
    expect(app.upgradeDialog).toMatch(/two interface faces/i);
    for (const face of ["Spectral", "Source Serif", "Schibsted", "Spline"]) {
      expect(app.upgradeDialog).toContain(face);
    }
  });
});

describe("trust copy — legal and marketing markup", () => {
  it("uses live sky names on the About page", () => {
    expect(docs.about).not.toMatch(/Sand Light|Moon Dark/);
    for (const sky of ["Midnight", "Aurora", "Ember", "Lunar", "Dusk"]) {
      expect(docs.about).toContain(sky);
    }
  });

  it("keeps the Terms skip-link target unique", () => {
    expect(docs.terms).toContain('id="your-content"');
    expect(docs.terms).not.toContain('id="content"');
  });

  it("renders no literal tabindex text on the privacy page", () => {
    expect(docs.privacy).not.toMatch(/tabindex=/i);
  });
});
