import { describe, expect, it } from "vitest";

import {
  isDiaryGateActive,
  resolveDiaryGate,
  type DiaryGateInput,
} from "./diary-gate";

/**
 * The unlock gate must treat the presence of the client-side master key as the
 * single source of truth for encrypted accounts. Authentication and the server
 * session are independent facts and must never be able to stand in for the key.
 */
function input(overrides: Partial<DiaryGateInput> = {}): DiaryGateInput {
  return {
    authenticated: true,
    isClientEncrypted: true,
    hasMasterKey: false,
    ...overrides,
  };
}

describe("resolveDiaryGate", () => {
  it("demands the Diary Password for an encrypted account without the key", () => {
    expect(
      resolveDiaryGate(input({ isClientEncrypted: true, hasMasterKey: false })),
    ).toBe("password");
  });

  it("allows content once the master key is in memory", () => {
    expect(resolveDiaryGate(input({ hasMasterKey: true }))).toBe("allowed");
  });

  it("allows a non-encrypted account without a key", () => {
    expect(
      resolveDiaryGate(input({ isClientEncrypted: false, hasMasterKey: false })),
    ).toBe("allowed");
  });

  it("lets the authentication flow take precedence over diary unlocking", () => {
    expect(
      resolveDiaryGate(input({ authenticated: false, hasMasterKey: false })),
    ).toBe("unauthenticated");
    expect(
      resolveDiaryGate(
        input({
          authenticated: false,
          isClientEncrypted: false,
          hasMasterKey: true,
        }),
      ),
    ).toBe("unauthenticated");
  });

  it("never reports allowed for an encrypted account without the master key", () => {
    for (const isClientEncrypted of [true, false]) {
      for (const hasMasterKey of [true, false]) {
        const state = resolveDiaryGate(
          input({ isClientEncrypted, hasMasterKey }),
        );
        if (isClientEncrypted && !hasMasterKey) {
          expect(state).not.toBe("allowed");
        }
      }
    }
  });
});

describe("isDiaryGateActive", () => {
  it("is active only for the Diary Password screen", () => {
    expect(isDiaryGateActive("password")).toBe(true);
    expect(isDiaryGateActive("allowed")).toBe(false);
    expect(isDiaryGateActive("unauthenticated")).toBe(false);
  });
});
