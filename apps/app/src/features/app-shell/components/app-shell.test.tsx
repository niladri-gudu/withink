import { cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Imported after the mocks below are registered; Vitest hoists `vi.mock`.
import { AppShell } from "./app-shell";

/**
 * Shell-level regression tests for the unlock lifecycle. These prove the shell
 * consumes the authoritative gate: an encrypted account with no master key must
 * always get the Diary Password surface, and the server's session alone can
 * never bypass it.
 */

const encryption = vi.hoisted(() => ({
  value: {
    masterKey: null as CryptoKey | null,
    setMasterKey: vi.fn(),
    isClientEncrypted: true,
    encryptionSalt: "salt",
    verificationCiphertext: "iv:ciphertext",
    recoverySalt: "",
    recoveryCiphertext: "",
    recoveryCreatedAt: null as string | null,
    kdfIterations: 600_000,
    encryptionSettingsSeeded: true,
    isUnlocked: false,
    setEncryptionSettings: vi.fn(),
    unlockWithPassword: vi.fn(),
    getUnlockProof: vi.fn(),
    resetWithRecovery: vi.fn(),
    saveRecoveryKey: vi.fn(),
    proofBindingRequired: false,
    setProofBindingRequired: vi.fn(),
    lock: vi.fn(),
  },
}));

vi.mock("@/providers/encryption-provider", () => ({
  useEncryption: () => encryption.value,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
}));

// The shell warms the memory index through a floating dynamic import once a
// master key exists. On a slow CI worker that import can resolve after the
// test environment is torn down ("EnvironmentTeardownError"). The warm-up is
// not under test here, so stub the lazily imported module to keep the lifecycle
// assertions deterministic.
vi.mock("@/features/search/services/memory-search", () => ({
  scheduleMemoryWarmup: vi.fn(),
}));

vi.mock("../hooks/use-sign-out", () => ({ useSignOut: () => vi.fn() }));

vi.mock("../../encryption/components/diary-password-unlock-screen", () => ({
  DiaryPasswordUnlockScreen: () => <div data-testid="password-screen" />,
}));
vi.mock("../../encryption/components/mandatory-diary-setup", () => ({
  MandatoryDiarySetup: () => <div data-testid="setup-screen" />,
}));
vi.mock("../../encryption/components/master-key-proof-bind-card", () => ({
  MasterKeyProofBindCard: () => <div data-testid="proof-card" />,
}));
vi.mock("../../encryption/components/recovery-setup-prompt", () => ({
  RecoverySetupPrompt: () => <div />,
}));
vi.mock("../../encryption/lib/recovery-key", () => ({
  RECOVERY_PROMPT_DISMISSED_KEY: "withink_recovery_prompt_dismissed",
}));
vi.mock("./header", () => ({ Header: () => <div /> }));
vi.mock("./sidebar", () => ({ Sidebar: () => <div /> }));
vi.mock("./tab-bar", () => ({ TabBar: () => <div /> }));

const USER = { name: "Ada", email: "ada@example.com" };

function encryptedSettings() {
  return {
    isClientEncrypted: true,
    encryptionSalt: "salt",
    verificationCiphertext: "iv:ciphertext",
    kdfIterations: 600_000,
  };
}

function renderShell(
  overrides: Partial<React.ComponentProps<typeof AppShell>> = {},
) {
  return render(
    <AppShell
      user={USER}
      initialEncryptionSettings={encryptedSettings()}
      serverToday="2026-12-01"
      {...overrides}
    >
      <div data-testid="content" />
    </AppShell>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  encryption.value.masterKey = null;
  encryption.value.isClientEncrypted = true;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AppShell unlock gate", () => {
  it("shows the Diary Password screen for a keyless encrypted account", async () => {
    renderShell();

    expect(await screen.findByTestId("password-screen")).toBeTruthy();
  });

  it("ignores stale Diary Lock storage keys (no PIN screen exists any more)", async () => {
    window.localStorage.setItem("withink_lock_enabled", "true");
    window.localStorage.setItem(
      "withink_encrypted_master_key",
      "iv:pin-wrapped-key",
    );

    renderShell();

    expect(await screen.findByTestId("password-screen")).toBeTruthy();
    expect(screen.queryByTestId("pin-screen")).toBeNull();
  });

  it("renders no unlock gate once the master key is present", async () => {
    window.localStorage.setItem("withink_recovery_prompt_dismissed", "true");
    encryption.value.masterKey = {} as CryptoKey;

    renderShell();

    expect(await screen.findByTestId("content")).toBeTruthy();
    expect(screen.queryByTestId("password-screen")).toBeNull();
  });

  it("does not render a diary gate when unauthenticated", async () => {
    renderShell({ user: null });

    expect(await screen.findByTestId("content")).toBeTruthy();
    expect(screen.queryByTestId("password-screen")).toBeNull();
  });

  it("keeps the legacy plaintext behaviour: setup, not an unlock gate", async () => {
    encryption.value.isClientEncrypted = false;
    // Skip the one-time privacy welcome so we land on the real setup surface.
    window.localStorage.setItem("withink-welcome-seen", "true");

    renderShell({
      initialEncryptionSettings: {
        isClientEncrypted: false,
        encryptionSalt: "",
        verificationCiphertext: "",
      },
    });

    expect(await screen.findByTestId("setup-screen")).toBeTruthy();
    expect(screen.queryByTestId("password-screen")).toBeNull();
  });

  it("does not render the setup surface during SSR while the welcome flag is unknown (first-run race)", () => {
    encryption.value.isClientEncrypted = false;

    const html = renderToString(
      <AppShell
        user={USER}
        initialEncryptionSettings={{
          isClientEncrypted: false,
          encryptionSalt: "",
          verificationCiphertext: "",
        }}
        serverToday="2026-12-01"
      >
        <div data-testid="content" />
      </AppShell>,
    );

    expect(html).not.toContain("setup-screen");
    expect(html).not.toContain("Your diary stays yours");
  });
});
