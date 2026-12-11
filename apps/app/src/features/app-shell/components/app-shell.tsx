"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { BrandLoader } from "@withink/ui/brand-loader";
import { Button } from "@withink/ui/button";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";

import { FULLSCREEN_ROUTE_PATTERN } from "@/constants/routes";
import { safeStorage } from "@/lib/safe-storage";
import { getLocalDateString } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";

import { DiaryPasswordUnlockScreen } from "../../encryption/components/diary-password-unlock-screen";
import { MandatoryDiarySetup } from "../../encryption/components/mandatory-diary-setup";
import { MasterKeyProofBindCard } from "../../encryption/components/master-key-proof-bind-card";
import { RecoverySetupPrompt } from "../../encryption/components/recovery-setup-prompt";
import { RECOVERY_PROMPT_DISMISSED_KEY } from "../../encryption/lib/recovery-key";
import { SyncConflictBanner } from "../../journal/components/sync-conflict-banner";
import { GlobalSearchDialog } from "../../search/components/global-search-dialog";
import { useGlobalSearchShortcut } from "../../search/hooks/use-global-search-shortcut";
import { OPEN_GLOBAL_SEARCH_EVENT } from "../../search/lib/search-events";
import { useSignOut } from "../hooks/use-sign-out";
import { isDiaryGateActive, resolveDiaryGate } from "../lib/diary-gate";
import {
  LEGACY_WELCOME_SEEN_KEY,
  resolveFirstRunSurface,
  welcomeSeenKeyForAccount,
} from "../lib/first-run";
import {
  SIDEBAR_STORAGE_KEY,
  writeSidebarPreference,
} from "../lib/sidebar-preference";
import { Header } from "./header";
import { RouteTransition } from "./route-transition";
import { Sidebar } from "./sidebar";
import { TabBar } from "./tab-bar";

interface EncryptionSettingsSeed {
  isClientEncrypted: boolean;
  encryptionSalt: string;
  verificationCiphertext: string;
  /** Stored PBKDF2 work factor (omitted by legacy rows → 100k default). */
  kdfIterations?: number;
  /** Recovery wrap + salt so the locked unlock screen can offer recovery. */
  recoverySalt?: string;
  recoveryCiphertext?: string;
  recoveryCreatedAt?: string | null;
}

/**
 * One-time, client-only welcome shown before the Diary Password setup. It
 * explains the zero-knowledge model in plain language before the user picks a
 * Diary Password and receives the recovery key they alone control. Purely
 * presentational — no crypto runs here; "Continue" reveals the unchanged
 * MandatoryDiarySetup underneath.
 */
function FirstRunWelcome({
  onContinue,
  onSignOut,
}: {
  onContinue: () => void;
  onSignOut: () => void;
}) {
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  // Focus the heading on mount so keyboard and screen-reader users land in
  // the gate rather than at the top of the document.
  React.useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const points = [
    {
      Icon: Lock,
      title: "Entries are encrypted in your browser",
      body: "Everything you write is locked on your device before it is saved. What reaches our servers is unreadable ciphertext.",
    },
    {
      Icon: ShieldCheck,
      title: "We cannot read your diary",
      body: "Your Diary Password never leaves your device and is never sent to us — so not even we can open your entries.",
    },
    {
      Icon: ArrowRight,
      title: "Keep your Diary Password and recovery key safe",
      body: "We hold no recovery key — you do. If you forget your Diary Password, your recovery key can reset it. If you lose both, nobody, including us, can recover your entries.",
    },
  ];

  return (
    <div className="bg-background flex min-h-dvh w-full items-center justify-center px-6 py-12">
      <div className="border-border bg-card w-full max-w-md rounded-lg border p-8">
        <div className="mb-5 flex items-center gap-2">
          <span aria-hidden="true" className="bg-accent h-px w-7" />
          <span className="text-readout text-muted-foreground">
            Before you begin
          </span>
        </div>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-foreground text-h1 focus:outline-none"
        >
          Your diary stays yours
        </h1>
        <p className="text-body text-muted-foreground mt-2">
          How Withink keeps your writing private, before you set your Diary
          Password.
        </p>

        <p className="text-caption mt-4">
          You can download a complete copy of your journal at any time from
          Settings → Your data.
        </p>

        <ul className="mt-7 space-y-0">
          {points.map(({ Icon, title, body }) => (
            <li
              key={title}
              className="border-border flex items-start gap-3 border-t py-4 last:border-b"
            >
              <Icon
                aria-hidden="true"
                className="text-accent mt-0.5 h-4 w-4 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-foreground text-sm font-semibold">{title}</p>
                <p className="text-caption mt-1">{body}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-8 flex flex-col gap-3">
          <Button onClick={onContinue} className="w-full">
            Continue to set up
            <ArrowRight aria-hidden="true" className="ml-2 h-4 w-4" />
          </Button>
          <button
            type="button"
            onClick={onSignOut}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -mx-2 min-h-11 cursor-pointer rounded-lg px-2 text-xs font-medium underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

interface AppShellProps {
  children: React.ReactNode;
  user: {
    name: string;
    email: string;
    image?: string | null;
  } | null;
  /** Server-seeded encryption settings so the shell boots configured without a round-trip. */
  initialEncryptionSettings?: EncryptionSettingsSeed | null;
  /** The server's UTC calendar date, used to avoid a needless refresh. */
  serverToday?: string | null;
  /**
   * Rail preference resolved from the `withink_rail` cookie by the server
   * layout. `null` means no cookie yet (adopt the legacy localStorage value
   * once, after mount).
   */
  initialSidebarCollapsed?: boolean | null;
}

export function AppShell({
  children,
  user,
  initialEncryptionSettings = null,
  serverToday = null,
  initialSidebarCollapsed = null,
}: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const signOut = useSignOut();
  // Seeded from the server cookie so the first paint already has the right
  // width. No mount-time width change, no layout shift.
  const [isCollapsed, setIsCollapsed] = React.useState(
    initialSidebarCollapsed ?? false,
  );
  const [mounted, setMounted] = React.useState(false);

  // Lazy-mount the search dialog on first open: closed shells (including the
  // SSR/test renders) never pay for its query hooks.
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchMounted, setSearchMounted] = React.useState(false);
  const openSearch = React.useCallback(() => {
    setSearchMounted(true);
    setSearchOpen(true);
  }, []);

  // Client-only first-run welcome flag. `null` until the storage read
  // completes after mount, so SSR and the hydration render agree (the setup
  // screen renders on the server exactly as before; the welcome only appears
  // once JS has confirmed it hasn't been seen).
  const [welcomeSeen, setWelcomeSeen] = React.useState<boolean | null>(null);
  const welcomeKey = user?.email ? welcomeSeenKeyForAccount(user.email) : null;
  React.useEffect(() => {
    const scoped =
      welcomeKey !== null && safeStorage.getItem(welcomeKey) === "true";
    // One-time migration from the browser-wide flag: an existing account is
    // not shown the welcome again. Removing the legacy key afterwards means a
    // different account created in this browser still gets the explanation.
    const legacy = safeStorage.getItem(LEGACY_WELCOME_SEEN_KEY) === "true";
    if (legacy && welcomeKey) {
      safeStorage.setItem(welcomeKey, "true");
      safeStorage.removeItem(LEGACY_WELCOME_SEEN_KEY);
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWelcomeSeen(scoped || legacy);
  }, [welcomeKey]);

  const handleContinueFromWelcome = React.useCallback(() => {
    if (welcomeKey) safeStorage.setItem(welcomeKey, "true");
    setWelcomeSeen(true);
  }, [welcomeKey]);

  // The editor route is a TRUE fullscreen writing surface: no mobile
  // masthead, no tab bar, and none of the page-content padding — the editor
  // owns its entire layout (header, overlays, scroll affordances). See the
  // journal surface brief and the z-index contract in globals.css.
  const isFullscreenRoute = FULLSCREEN_ROUTE_PATTERN.test(pathname ?? "");

  const {
    isClientEncrypted,
    masterKey,
    setEncryptionSettings,
    proofBindingRequired,
    encryptionSettingsSeeded,
    recoveryCiphertext,
  } = useEncryption();

  const [showRecoveryPrompt, setShowRecoveryPrompt] = React.useState(false);

  // Seed the encryption provider from server-rendered settings. No network
  // round-trip on mount — the layout already loaded these values. Layout effect
  // so existing encrypted users never flash the setup screen before the seed.
  // The server passes null when no settings doc exists yet (brand-new users);
  // seeding the same defaults getEncryptionSettingsAction returned for that
  // case is required — otherwise encryptionSettingsSeeded never flips true and
  // the shell renders its pulsing placeholder forever.
  React.useLayoutEffect(() => {
    setEncryptionSettings(
      initialEncryptionSettings ?? {
        isClientEncrypted: false,
        encryptionSalt: "",
        verificationCiphertext: "",
      },
    );
  }, [initialEncryptionSettings, setEncryptionSettings]);

  // One-time cleanup of storage keys left behind by the removed Diary Lock.
  // These held a PIN-wrapped key and per-device lock flags; nothing reads them
  // anymore, so drop them once this authenticated shell mounts.
  React.useEffect(() => {
    safeStorage.removeItem("withink_lock_enabled");
    safeStorage.removeItem("withink_encrypted_master_key");
    safeStorage.removeSessionItem("withink_pin_setup_dismissed");
  }, []);

  // One-time nudge for zero-knowledge accounts that sealed their diary before
  // recovery keys existed. Only offered once the master key is actually in
  // memory (so the wrap can be created) and the server settings are seeded (so
  // an empty ciphertext means "none", not "not loaded yet"). Accounts still
  // waiting on master-key proof binding are skipped: the server refuses a
  // recovery wrap without that proof, so the prompt would be a dead end.
  React.useEffect(() => {
    if (
      !user ||
      !isClientEncrypted ||
      !masterKey ||
      !encryptionSettingsSeeded ||
      !!recoveryCiphertext ||
      proofBindingRequired ||
      safeStorage.getItem(RECOVERY_PROMPT_DISMISSED_KEY) === "true"
    ) {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShowRecoveryPrompt(true);
  }, [
    user,
    isClientEncrypted,
    masterKey,
    encryptionSettingsSeeded,
    recoveryCiphertext,
    proofBindingRequired,
  ]);

  // Warm the on-device memory index after unlock, in idle time. Imported
  // dynamically so the engine never enters the initial route chunk; a lock
  // cancels it via the memory-index bus. Errors only cost a rebuild later.
  React.useEffect(() => {
    if (!isClientEncrypted || !masterKey) return;
    let cancelled = false;
    void import("@/features/search/services/memory-search").then(
      ({ scheduleMemoryWarmup }) => {
        if (!cancelled) scheduleMemoryWarmup(masterKey);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [isClientEncrypted, masterKey]);

  React.useEffect(() => {
    // One-time adoption of the pre-cookie preference. New writes persist the
    // cookie, so this only runs on a browser that collapsed the rail before
    // the cookie existed.
    if (initialSidebarCollapsed === null) {
      const saved = safeStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved !== null) {
        const collapsed = saved === "true";
        writeSidebarPreference(collapsed);
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setIsCollapsed(collapsed);
      }
    }
    setMounted(true);
  }, [initialSidebarCollapsed]);

  React.useEffect(() => {
    const getCookie = (name: string) => {
      const match = document.cookie.match(
        new RegExp("(^| )" + name + "=([^;]+)"),
      );
      return match ? match[2] : null;
    };

    const localDateStr = getLocalDateString();
    const existingCookie = getCookie("withink-local-date");

    if (existingCookie !== localDateStr) {
      document.cookie = `withink-local-date=${localDateStr}; path=/; max-age=31536000; SameSite=Lax`;
      // Only refresh when the server's UTC date actually differs from the
      // viewer's local date. On a brand-new device the cookie is missing but
      // the rendered date is usually already correct, and refreshing there
      // forced a second full server render on every first visit.
      // Use a soft refresh (not a full reload) so in-memory client state such as
      // the decrypted master key survives. A hard reload on a new device would
      // re-prompt for the Diary Password immediately after unlocking.
      if (serverToday !== localDateStr) {
        router.refresh();
      }
    }

    // Persist the client timezone offset so SSR can render timezone-correct
    // insights (and avoid a client-side recompute) on the next navigation.
    const tzOffset = new Date().getTimezoneOffset();
    if (getCookie("withink-tz-offset") !== String(tzOffset)) {
      document.cookie = `withink-tz-offset=${tzOffset}; path=/; max-age=31536000; SameSite=Lax`;
    }
  }, [router, serverToday]);

  const handleToggleCollapse = () => {
    const nextCollapsed = !isCollapsed;
    setIsCollapsed(nextCollapsed);
    // Cookie first: the next server render must paint the chosen width.
    writeSidebarPreference(nextCollapsed);
    safeStorage.setItem(SIDEBAR_STORAGE_KEY, String(nextCollapsed));
  };

  // The single authoritative unlock decision. For zero-knowledge accounts the
  // presence of the in-memory master key — not the auth session — decides
  // whether ciphertext may render.
  const gateState = React.useMemo(
    () =>
      resolveDiaryGate({
        authenticated: !!user,
        isClientEncrypted,
        hasMasterKey: masterKey !== null,
      }),
    [user, isClientEncrypted, masterKey],
  );

  // Exactly one gate may be visible at a time. Independent overlays each render
  // a fixed inset-0 layer and some install their own focus trap; mounting two
  // at once produced competing traps and a reachable "lower" layer. Resolve a
  // strict priority: unlock gate → proof binding → recovery hint.
  const gateActive = mounted && isDiaryGateActive(gateState);
  const showPasswordScreen = mounted && gateState === "password";
  const showProofCard = gateState === "allowed" && proofBindingRequired;
  const showRecoveryPromptCard =
    gateState === "allowed" && !showProofCard && showRecoveryPrompt;

  // While a gate screen is up, the diary underneath must be inert to assistive
  // tech — otherwise screen readers and keyboard focus can browse locked
  // content behind the overlay.
  const isGated = gateActive || showProofCard || showRecoveryPromptCard;

  // One Cmd/Ctrl+K listener for every app surface. Stands down while typing or
  // while a gate/modal owns focus.
  useGlobalSearchShortcut({
    enabled: mounted && !isGated,
    onOpen: openSearch,
  });

  // The fullscreen editor does not receive shell callbacks, so its page-actions
  // sheet asks for search through this one event.
  React.useEffect(() => {
    const handleOpen = () => openSearch();
    window.addEventListener(OPEN_GLOBAL_SEARCH_EVENT, handleOpen);
    return () =>
      window.removeEventListener(OPEN_GLOBAL_SEARCH_EVENT, handleOpen);
  }, [openSearch]);

  // Wait for the server-seeded encryption settings before deciding this is a
  // legacy (non-ZK) account: mounting MandatoryDiarySetup during the pre-seed
  // window flashed the wrong screen and fired migration actions on every load.
  // Known-unencrypted account (no settings doc yet, or a legacy doc with the
  // flag off). Decide from the server-provided prop, NOT the client-only
  // seeded flag: during SSR/hydration the provider hasn't been seeded yet, so
  // gating on it emitted the pulsing placeholder in the initial HTML and left
  // every fresh signup staring at it until JavaScript finished loading.
  if (
    user &&
    !isClientEncrypted &&
    (!initialEncryptionSettings || !initialEncryptionSettings.isClientEncrypted)
  ) {
    // The welcome flag is client-only (localStorage), so it is `null` during
    // SSR and the first client render. Hold a neutral surface until it is
    // known: mounting `MandatoryDiarySetup` while `welcomeSeen` was still null
    // flashed the setup form, ran its migration preload, then unmounted it
    // mid-interaction when the mount effect resolved the flag — the
    // intermittent first-run/ timeline-E2E stall.
    const firstRunSurface = resolveFirstRunSurface(welcomeSeen);
    if (firstRunSurface === "loading") {
      return <BrandLoader />;
    }
    // First run only: a plain-language explainer before the user chooses a
    // password they can never recover. Falls through to the unchanged setup.
    if (firstRunSurface === "welcome") {
      return (
        <FirstRunWelcome
          onContinue={handleContinueFromWelcome}
          onSignOut={() => void signOut()}
        />
      );
    }
    return (
      <MandatoryDiarySetup
        email={user.email}
        onSetupSuccess={() => {
          // Setup writes the master key into the encryption provider, so the
          // gate resolves to "allowed" on the next render.
        }}
      />
    );
  }

  return (
    <>
      {showPasswordScreen && (
        <DiaryPasswordUnlockScreen onSignOut={() => void signOut()} />
      )}

      {showProofCard && <MasterKeyProofBindCard />}

      {showRecoveryPromptCard && user && (
        <RecoverySetupPrompt
          email={user.email}
          onDone={() => {
            setShowRecoveryPrompt(false);
            safeStorage.setItem(RECOVERY_PROMPT_DISMISSED_KEY, "true");
          }}
        />
      )}

      <div
        // The composition is capped so an ultrawide monitor does not open a
        // dead band between the register and the journal; past 1600px the pair
        // centres as one object instead of the rail staying welded to the edge.
        className="bg-background mx-auto flex h-dvh w-full max-w-[1600px] overflow-hidden"
        inert={isGated ? true : undefined}
        style={
          {
            // The register is an edge-hung margin with one hairline on its
            // right, so its width is also the space it occupies.
            "--rail-w": isCollapsed ? "64px" : "232px",
            // Fixed editor chrome aligns to the rail's right edge.
            "--sidebar-width": isCollapsed ? "64px" : "232px",
            // How far the capped shell is inset from the viewport, so fixed
            // chrome inside it can align to the same edge at any width.
            "--shell-inset": "max(0px, calc((100vw - 1600px) / 2))",
          } as React.CSSProperties
        }
      >
        <a
          href="#main-content"
          className="focus:bg-background focus:text-foreground focus:border-border focus:ring-ring sr-only text-sm font-medium focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-9999 focus:rounded-md focus:border focus:px-4 focus:py-2 focus:shadow-lg focus:ring-2 focus:ring-offset-2 focus:outline-none"
        >
          Skip to main content
        </a>

        <Sidebar
          isCollapsed={isCollapsed}
          onToggleCollapse={handleToggleCollapse}
          onOpenSearch={openSearch}
          user={user}
        />

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {!isFullscreenRoute && <Header />}

          <main
            id="main-content"
            // Focusable target so the skip link reliably moves focus here.
            tabIndex={-1}
            className="no-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto focus:outline-none"
          >
            {/* Fullscreen routes (the journal editor) render full-bleed and
                own their entire layout; every other page sits in the shared
                centered content column. This branch — not negative-margin
                hacks — is the documented escape hatch from shell padding. */}
            {isFullscreenRoute ? (
              children
            ) : (
              <div className="flex w-full flex-1 flex-col items-center">
                {/* Phones reserve clearance for the bottom tab bar (plus the
                    iOS home indicator). */}
                <div className="w-full max-w-5xl flex-1 px-5 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 md:py-10 lg:px-10">
                  <RouteTransition>{children}</RouteTransition>
                </div>
              </div>
            )}
          </main>

          {!isGated && !isFullscreenRoute && <TabBar user={user} />}
        </div>
      </div>

      {/* Conflicts never block the diary; they surface an explicit choice
          until the user resolves them. Both versions stay saved meanwhile. */}
      {!isGated && <SyncConflictBanner />}

      {/* Mounted on first use so closed shells (and SSR/tests) never pay for
          the search query hooks. */}
      {searchMounted && !isGated && (
        <GlobalSearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
      )}
    </>
  );
}
