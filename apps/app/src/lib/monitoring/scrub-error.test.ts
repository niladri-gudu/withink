import { describe, expect, it } from "vitest";

import { scrubContent, scrubErrorUrl } from "./scrub-error";

/**
 * Zero-egress guard for client error reports: a typed search term or secret in
 * the URL/free text must never reach the server log that the monitoring route
 * writes to.
 */
describe("scrubErrorUrl", () => {
  it("drops the query string and fragment", () => {
    const url =
      "https://app.withink.me/entries?search=PRIVATE_JOURNAL_SENTINEL#anchor";
    const scrubbed = scrubErrorUrl(url);

    expect(scrubbed).toBe("https://app.withink.me/entries");
    expect(scrubbed).not.toContain("PRIVATE_JOURNAL_SENTINEL");
  });

  it("redacts key-shaped material that appears in the path", () => {
    const key = "a".repeat(64);
    expect(scrubErrorUrl(`https://app.withink.me/x/${key}`)).toContain(
      "[REDACTED_HEX_64]",
    );
  });

  it("fails closed on an unparseable url", () => {
    expect(scrubErrorUrl("not a url")).toBe("[REDACTED_URL]");
  });
});

describe("scrubContent", () => {
  it("redacts quoted journal text", () => {
    const message = 'Failed to render "PRIVATE_JOURNAL_SENTINEL"';
    expect(scrubContent(message)).not.toContain("PRIVATE_JOURNAL_SENTINEL");
  });

  it("redacts emails, uuids, and recovery codes", () => {
    const text =
      "writer@withink.me 123e4567-e89b-12d3-a456-426614174000 ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567";
    const scrubbed = scrubContent(text);

    expect(scrubbed).not.toContain("writer@withink.me");
    expect(scrubbed).not.toContain("123e4567-e89b-12d3-a456-426614174000");
    expect(scrubbed).not.toContain("ABCD-EFGH-IJKL-MNOP-QRST-UVWX-YZ23-4567");
  });
});
