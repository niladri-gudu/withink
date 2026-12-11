import { describe, expect, it } from "vitest";

import {
  canSafelySave,
  describeLoadFailure,
  editorLoadReducer,
  initialEditorLoadState,
  isLoadResolved,
  isLoadUnresolved,
  type EditorLoadState,
  type LoadFailureState,
} from "./editor-lifecycle";

const DATE = "2026-01-01";
const NEXT_DATE = "2026-01-02";

const decryptionFailure: LoadFailureState = {
  kind: "decryption_error",
  title: "This entry couldn't be opened",
  message: "We couldn't decrypt this entry.",
  recoverable: true,
};

function resolved(date = DATE, attempt = 0): EditorLoadState {
  return editorLoadReducer(initialEditorLoadState(date), {
    type: "resolved",
    date,
    attempt,
  });
}

describe("editorLoadReducer", () => {
  it("starts unresolved for its date", () => {
    const state = initialEditorLoadState(DATE);
    expect(state).toEqual({
      date: DATE,
      attempt: 0,
      status: "unresolved",
      failure: null,
    });
  });

  it("resets when navigating to a different date", () => {
    const state = editorLoadReducer(resolved(), {
      type: "navigate",
      date: NEXT_DATE,
    });
    expect(state).toEqual(initialEditorLoadState(NEXT_DATE));
  });

  it("does not churn state when navigating to the same date", () => {
    const state = resolved();
    expect(editorLoadReducer(state, { type: "navigate", date: DATE })).toBe(
      state,
    );
  });

  it("bumps the attempt and clears the failure on retry", () => {
    const failed = editorLoadReducer(initialEditorLoadState(DATE), {
      type: "failed",
      date: DATE,
      attempt: 0,
      failure: decryptionFailure,
    });
    const retried = editorLoadReducer(failed, { type: "retry", date: DATE });
    expect(retried).toEqual({
      date: DATE,
      attempt: 1,
      status: "unresolved",
      failure: null,
    });
  });

  it("ignores a retry for a date it is not tracking", () => {
    const state = resolved();
    expect(editorLoadReducer(state, { type: "retry", date: NEXT_DATE })).toBe(
      state,
    );
  });

  it("accepts a resolution for the active attempt", () => {
    const state = resolved();
    expect(state.status).toBe("resolved");
    expect(state.failure).toBeNull();
  });

  it("ignores a resolution from a superseded retry (E5)", () => {
    const retried = editorLoadReducer(resolved(), {
      type: "retry",
      date: DATE,
    });
    const stale = editorLoadReducer(retried, {
      type: "resolved",
      date: DATE,
      attempt: 0,
    });
    expect(stale).toBe(retried);
    expect(stale.status).toBe("unresolved");
  });

  it("ignores a resolution for a different date (E5)", () => {
    const state = initialEditorLoadState(DATE);
    expect(
      editorLoadReducer(state, {
        type: "resolved",
        date: NEXT_DATE,
        attempt: 0,
      }),
    ).toBe(state);
  });

  it("clears a prior failure when the retried load resolves (E9)", () => {
    const failed = editorLoadReducer(initialEditorLoadState(DATE), {
      type: "failed",
      date: DATE,
      attempt: 0,
      failure: decryptionFailure,
    });
    const retried = editorLoadReducer(failed, { type: "retry", date: DATE });
    const recovered = editorLoadReducer(retried, {
      type: "resolved",
      date: DATE,
      attempt: 1,
    });
    expect(recovered.status).toBe("resolved");
    expect(recovered.failure).toBeNull();
  });

  it("keeps the resolved identity stable on a duplicate resolution", () => {
    const state = resolved();
    expect(
      editorLoadReducer(state, {
        type: "resolved",
        date: DATE,
        attempt: 0,
      }),
    ).toBe(state);
  });

  it("records a failure while unresolved", () => {
    const state = editorLoadReducer(initialEditorLoadState(DATE), {
      type: "failed",
      date: DATE,
      attempt: 0,
      failure: decryptionFailure,
    });
    expect(state.status).toBe("failed");
    expect(state.failure).toBe(decryptionFailure);
  });

  it("ignores a failure after a successful resolution (visible content wins)", () => {
    const state = resolved();
    expect(
      editorLoadReducer(state, {
        type: "failed",
        date: DATE,
        attempt: 0,
        failure: decryptionFailure,
      }),
    ).toBe(state);
  });

  it("ignores a failure from a stale attempt", () => {
    const retried = editorLoadReducer(resolved(), {
      type: "retry",
      date: DATE,
    });
    expect(
      editorLoadReducer(retried, {
        type: "failed",
        date: DATE,
        attempt: 0,
        failure: decryptionFailure,
      }),
    ).toBe(retried);
  });
});

describe("lifecycle selectors", () => {
  it("reports unresolved only before a definitive outcome", () => {
    expect(isLoadUnresolved(initialEditorLoadState(DATE))).toBe(true);
    expect(isLoadUnresolved(resolved())).toBe(false);
  });

  it("reports resolved only for a writable resolution", () => {
    expect(isLoadResolved(initialEditorLoadState(DATE))).toBe(false);
    expect(isLoadResolved(resolved())).toBe(true);
  });

  it("allows saving only when resolved, ready, and keyed", () => {
    const ready = resolved();
    expect(canSafelySave(ready, true, true)).toBe(true);
    expect(canSafelySave(ready, false, true)).toBe(false);
    expect(canSafelySave(ready, true, false)).toBe(false);
    expect(canSafelySave(initialEditorLoadState(DATE), true, true)).toBe(false);
  });

  it("never allows saving from a failed load (E2/E3)", () => {
    const failed = editorLoadReducer(initialEditorLoadState(DATE), {
      type: "failed",
      date: DATE,
      attempt: 0,
      failure: decryptionFailure,
    });
    expect(canSafelySave(failed, true, true)).toBe(false);
  });
});

describe("describeLoadFailure", () => {
  it("does not promise a retry the lifecycle cannot perform for locked", () => {
    const failure = describeLoadFailure({ kind: "locked" });
    expect(failure.title).toBe("Your diary is locked");
    expect(failure.recoverable).toBe(true);
  });

  it("distinguishes network, unauthorized, and generic fetch failures", () => {
    expect(
      describeLoadFailure({ kind: "fetch_error", reason: "network_error" })
        .message,
    ).toContain("couldn't reach the server");
    expect(
      describeLoadFailure({ kind: "fetch_error", reason: "unauthorized" })
        .message,
    ).toContain("session needs refreshing");
    expect(
      describeLoadFailure({ kind: "fetch_error", reason: "server_error" })
        .message,
    ).toContain("couldn't open this page");
  });

  it("treats corrupt content as unreadable, not empty", () => {
    const failure = describeLoadFailure({
      kind: "invalid_content",
      scope: "server",
    });
    expect(failure.message).toContain("saved content has not been changed");
  });
});
