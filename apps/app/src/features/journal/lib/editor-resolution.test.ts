import { describe, expect, it } from "vitest";

import { decideResolutionTarget, payloadSignature } from "./editor-resolution";

describe("decideResolutionTarget", () => {
  it("mounts when no editor is live", () => {
    expect(
      decideResolutionTarget({
        hasLiveEditor: false,
        duplicatePayload: false,
        documentUntouched: false,
      }),
    ).toBe("mount");
  });

  it("skips a duplicate payload", () => {
    expect(
      decideResolutionTarget({
        hasLiveEditor: true,
        duplicatePayload: true,
        documentUntouched: true,
      }),
    ).toBe("skip");
  });

  it("repaints a mounted editor only while its document is untouched", () => {
    expect(
      decideResolutionTarget({
        hasLiveEditor: true,
        duplicatePayload: false,
        documentUntouched: true,
      }),
    ).toBe("repaint");
  });

  it("never overwrites a document the writer has edited (E5)", () => {
    expect(
      decideResolutionTarget({
        hasLiveEditor: true,
        duplicatePayload: false,
        documentUntouched: false,
      }),
    ).toBe("skip");
  });
});

describe("payloadSignature", () => {
  it("treats structurally equal payloads as duplicates", () => {
    expect(payloadSignature({ type: "doc", content: [] })).toBe(
      payloadSignature({ type: "doc", content: [] }),
    );
  });

  it("distinguishes different content", () => {
    expect(payloadSignature({ type: "doc", content: [] })).not.toBe(
      payloadSignature({ type: "doc", content: [{ type: "paragraph" }] }),
    );
  });
});
