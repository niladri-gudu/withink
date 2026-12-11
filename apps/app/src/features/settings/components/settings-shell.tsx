"use client";

import * as React from "react";
import Image from "next/image";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import {
  Bell,
  Camera,
  Check,
  Cloud,
  CreditCard,
  Download,
  Loader2,
  LogOut,
  MonitorSmartphone,
  Palette,
  Shield,
  Trash2,
  TriangleAlert,
  User,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { authClient } from "@/lib/auth-client";
import { useEncryption } from "@/providers/encryption-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useSignOut } from "@/features/app-shell/hooks/use-sign-out";
import { BillingSection } from "@/features/billing/components/billing-section";
import type { ResolvedPlan } from "@/features/billing/config/plans";
import { ZkChangeDialog } from "@/features/encryption/components/zk-change-dialog";
import { ZkRecoveryDialog } from "@/features/encryption/components/zk-recovery-dialog";
import { ZkSetupDialog } from "@/features/encryption/components/zk-setup-dialog";
import { DataExportCard } from "@/features/export/components/data-export-card";
import { DataImportCard } from "@/features/export/components/data-import-card";
import { SyncStatusCard } from "@/features/journal/components/sync-status-card";
import { NotificationSettings } from "@/features/notifications/components/notification-settings";
import { useLocalPlan } from "@/features/profile/use-local-plan";
import { InstallAppCard } from "@/features/pwa/components/install-app-card";
import { AppearanceSettings } from "@/features/settings/appearance/appearance-settings";
import { DeleteAccountDialog } from "@/features/settings/components/delete-account-dialog";
import { LocalDataCard } from "@/features/settings/components/local-data-card";
import { SettingsSectionIndex } from "@/features/settings/components/settings-section-index";
import {
  ReadoutRow,
  SettingNote,
  SettingSection,
  StateChip,
  Subsection,
} from "@/features/settings/components/settings-ui";
import { normalizeSettingsHash } from "@/features/settings/lib/settings-sections";

const PLAN_LABELS: Record<ResolvedPlan, string> = {
  free: "Free plan",
  plus: "Plus plan",
  pro: "Pro plan",
};

interface SettingsShellProps {
  initialUser: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
  /** Server-resolved plan — gates curated appearance selection. Omitted for
   *  encrypted accounts, which read the cached plan locally. */
  plan?: ResolvedPlan;
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters"),
    confirmPassword: z
      .string()
      .min(8, "Confirm password must be at least 8 characters"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type PasswordFormValues = z.infer<typeof passwordSchema>;

export function SettingsShell({ initialUser, plan }: SettingsShellProps) {
  const [user, setUser] = React.useState(initialUser);
  const signOut = useSignOut();
  // One tap must not throw away the local master key (MOB-11 convention).
  const [signOutOpen, setSignOutOpen] = React.useState(false);
  const [signOutPending, setSignOutPending] = React.useState(false);
  // Encrypted accounts render settings without a server entitlements read;
  // the local profile supplies the plan and refreshes in the background.
  const localPlan = useLocalPlan();
  const resolvedPlan = plan ?? localPlan.plan;

  // ---- Section navigation -------------------------------------------------
  // Sections stay collapsed by default on phones; deep links, the index and
  // the disclosure buttons all drive this one map.
  const [openSections, setOpenSections] = React.useState<
    Record<string, boolean>
  >({});

  const setSectionOpen = React.useCallback((id: string, next: boolean) => {
    setOpenSections((previous) =>
      previous[id] === next ? previous : { ...previous, [id]: next },
    );
  }, []);

  const openSection = React.useCallback((rawHash: string) => {
    const rawId = rawHash.replace(/^#/, "");
    const sectionId = normalizeSettingsHash(rawId);
    if (!sectionId) return;

    setOpenSections((previous) =>
      previous[sectionId] ? previous : { ...previous, [sectionId]: true },
    );

    // Wait one task so a collapsed mobile section has laid itself out before
    // scrolling. The focus call moves keyboard/screen-reader users to the
    // destination rather than leaving them at the top of the page.
    window.setTimeout(() => {
      const targetId = rawId === "data-export" ? rawId : sectionId;
      const element = document.getElementById(targetId);
      if (!element) return;
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      element.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
      element.focus({ preventScroll: true });
    }, 0);
  }, []);

  React.useEffect(() => {
    const applyHash = () => {
      if (window.location.hash) openSection(window.location.hash);
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [openSection]);

  const sectionProps = (id: string) => ({
    id,
    open: !!openSections[id],
    onOpenChange: (next: boolean) => setSectionOpen(id, next),
  });

  // ---- Profile -------------------------------------------------------------
  const [profileName, setProfileName] = React.useState(user.name);
  const [isSavingProfile, setIsSavingProfile] = React.useState(false);
  const [avatarUploading, setAvatarUploading] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Security (Password) Form
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
  });

  // ---- Privacy & security ---------------------------------------------------
  const {
    masterKey,
    isClientEncrypted,
    recoveryCiphertext,
    recoveryCreatedAt,
  } = useEncryption();

  const [showZKSetupModal, setShowZKSetupModal] = React.useState(false);
  const [showZKChangeModal, setShowZKChangeModal] = React.useState(false);
  const [showZKRecoveryModal, setShowZKRecoveryModal] = React.useState(false);
  const [showDeleteModal, setShowDeleteModal] = React.useState(false);

  // ---- Your data -------------------------------------------------------------
  const [accounts, setAccounts] = React.useState<
    { providerId?: string; provider?: string }[]
  >([]);
  const [accountsLoading, setAccountsLoading] = React.useState(true);

  React.useEffect(() => {
    authClient
      .listAccounts()
      .then((res) => {
        // The SDK returns either the raw account array or a `{ data }`
        // envelope depending on version. Accept both, or credential users
        // silently lose the delete-account password field.
        const raw = res as unknown;
        const list = Array.isArray(raw)
          ? raw
          : ((raw as { data?: unknown; accounts?: unknown })?.data ??
            (raw as { accounts?: unknown })?.accounts);
        if (Array.isArray(list)) {
          setAccounts(list as { providerId?: string; provider?: string }[]);
        }
      })
      .catch(() => {
        setAccounts([]);
      })
      .finally(() => {
        setAccountsLoading(false);
      });
  }, []);

  // Profile Upload Handler
  const handleAvatarClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      if (!file) return;

      // Limit size to 5MB
      if (file.size > 5 * 1024 * 1024) {
        toast.error("Avatar image size must be under 5MB");
        return;
      }

      setAvatarUploading(true);
      const toastId = toast.loading("Uploading avatar...");

      try {
        // 1. Fetch Presigned URL
        const res = await fetch("/api/media/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: file.name,
            contentType: file.type,
            size: file.size,
            folder: "avatar",
          }),
        });

        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || "Failed to generate upload URL");
        }

        const { presignedUrl, publicUrl } = await res.json();

        // 2. PUT file to R2
        const putRes = await fetch(presignedUrl, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": file.type },
        });

        if (!putRes.ok) {
          throw new Error("Failed to upload file to storage");
        }

        // 3. Update User Profile in Better Auth
        const updateRes = await authClient.updateUser({
          image: publicUrl,
        });

        if (updateRes.error) {
          throw new Error(updateRes.error.message || "Failed to sync profile");
        }

        setUser((prev) => ({ ...prev, image: publicUrl }));
        toast.success("Avatar updated successfully", { id: toastId });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Failed to upload avatar";
        toast.error(message, { id: toastId });
      } finally {
        setAvatarUploading(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    }
  };

  // Save Profile Name
  const handleSaveProfile = async () => {
    if (!profileName.trim()) {
      toast.error("Name cannot be empty");
      return;
    }

    setIsSavingProfile(true);
    const toastId = toast.loading("Updating profile details...");

    try {
      const res = await authClient.updateUser({
        name: profileName,
      });

      if (res.error) {
        throw new Error(res.error.message);
      }

      setUser((prev) => ({ ...prev, name: profileName }));
      toast.success("Profile updated", { id: toastId });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to update profile";
      toast.error(message, { id: toastId });
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Security Form Submission
  const onSavePassword = async (data: PasswordFormValues) => {
    const res = await authClient.changePassword({
      currentPassword: data.currentPassword,
      newPassword: data.newPassword,
      revokeOtherSessions: true,
    });

    if (res.error) {
      toast.error(res.error.message || "Failed to update password");
    } else {
      toast.success("Password changed successfully");
      reset();
    }
  };

  const handleLogout = async () => {
    setSignOutPending(true);
    try {
      await signOut();
    } finally {
      setSignOutPending(false);
      setSignOutOpen(false);
    }
  };

  const userInitials = user.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "W";

  // Better Auth's account records use `providerId`; tolerate `provider` for
  // older client shapes. Checking only `provider` hid the password field from
  // credential users while the server still required it, making account
  // deletion impossible from Settings.
  const providerOf = (account: { providerId?: string; provider?: string }) =>
    account.providerId ?? account.provider ?? "";

  // Check if user is linked with Google
  const isGoogleLinked =
    accounts.some((acc) => providerOf(acc) === "google") ||
    user.image?.includes("googleusercontent");

  const hasCredentialAccount = accounts.some(
    (account) => providerOf(account) === "credential",
  );

  const planReadout = PLAN_LABELS[resolvedPlan].toUpperCase();
  const accountReadout = accountsLoading
    ? "CHECKING"
    : isGoogleLinked
      ? "GOOGLE"
      : "EMAIL";
  const securityReadout = isClientEncrypted ? "ENCRYPTED" : "STANDARD";

  return (
    <div className="w-full">
      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:items-start lg:gap-10">
        <SettingsSectionIndex onSelect={openSection} />

        <div className="min-w-0">
          {/* ==================== Identity ==================== */}
          <SettingSection
            {...sectionProps("profile")}
            icon={User}
            title="Profile"
            description="Your name and photo, as they appear across your diary."
            readout={accountReadout}
          >
            <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
              <div className="relative shrink-0 self-start">
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept="image/*"
                  onChange={handleFileChange}
                  disabled={avatarUploading}
                />
                <button
                  type="button"
                  onClick={handleAvatarClick}
                  disabled={avatarUploading}
                  aria-label="Change profile photo"
                  className="border-border bg-secondary/60 focus-visible:ring-ring group focus-visible:ring-offset-background relative flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border transition-opacity focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
                >
                  {user.image ? (
                    <Image
                      src={user.image}
                      alt={user.name}
                      fill
                      sizes="80px"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-foreground font-serif text-2xl font-semibold">
                      {userInitials}
                    </span>
                  )}
                  <span className="bg-foreground/45 text-background absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    {avatarUploading ? (
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                    ) : (
                      <Camera className="h-5 w-5" aria-hidden />
                    )}
                  </span>
                </button>
              </div>

              <div className="w-full max-w-lg flex-1 space-y-5">
                <div className="space-y-2">
                  <label
                    htmlFor="display-name"
                    className="text-body-small text-foreground font-medium"
                  >
                    Display name
                  </label>
                  <Input
                    id="display-name"
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    placeholder="Enter your name"
                    autoComplete="name"
                    className="h-11"
                  />
                </div>

                <dl className="border-border/60 border-t">
                  <ReadoutRow label="Email" value={user.email} />
                  <ReadoutRow label="Sign-in" value={accountReadout} />
                </dl>

                <div className="flex justify-end">
                  <Button
                    onClick={() => void handleSaveProfile()}
                    disabled={
                      isSavingProfile || profileName.trim() === user.name
                    }
                    className="gap-2 px-6"
                  >
                    {isSavingProfile && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    )}
                    {isSavingProfile ? "Saving" : "Save changes"}
                  </Button>
                </div>
              </div>
            </div>
          </SettingSection>

          {/* ==================== Privacy & security ==================== */}
          <SettingSection
            {...sectionProps("security")}
            icon={Shield}
            title="Privacy & security"
            description="Your sign-in password and zero-knowledge encryption."
            readout={securityReadout}
          >
            <div className="border-border/60 mb-6 border-b pb-5">
              <SettingNote icon={Download}>
                Everything you have written can leave with you.{" "}
                <a
                  href="#data-export"
                  onClick={(event) => {
                    event.preventDefault();
                    openSection("#data-export");
                  }}
                  className="text-foreground underline underline-offset-2 hover:no-underline"
                >
                  Download a copy
                </a>{" "}
                from Your data whenever you like.
              </SettingNote>
            </div>

            <Subsection title="Sign-in password">
              {isGoogleLinked ? (
                <SettingNote icon={Check} tone="accent">
                  Signed in with Google. Your sign-in is handled by Google, so
                  there is no password to change here.
                </SettingNote>
              ) : (
                <form
                  onSubmit={handleSubmit(onSavePassword)}
                  className="space-y-5"
                >
                  <div className="space-y-2">
                    <label
                      htmlFor="current-password"
                      className="text-body-small text-foreground font-medium"
                    >
                      Current password
                    </label>
                    <Input
                      id="current-password"
                      type="password"
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className="h-11"
                      {...register("currentPassword")}
                    />
                    {errors.currentPassword && (
                      <p className="text-caption text-destructive">
                        {errors.currentPassword.message}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label
                        htmlFor="new-password"
                        className="text-body-small text-foreground font-medium"
                      >
                        New password
                      </label>
                      <Input
                        id="new-password"
                        type="password"
                        autoComplete="new-password"
                        placeholder="••••••••"
                        className="h-11"
                        {...register("newPassword")}
                      />
                      {errors.newPassword && (
                        <p className="text-caption text-destructive">
                          {errors.newPassword.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label
                        htmlFor="confirm-password"
                        className="text-body-small text-foreground font-medium"
                      >
                        Confirm password
                      </label>
                      <Input
                        id="confirm-password"
                        type="password"
                        autoComplete="new-password"
                        placeholder="••••••••"
                        className="h-11"
                        {...register("confirmPassword")}
                      />
                      {errors.confirmPassword && (
                        <p className="text-caption text-destructive">
                          {errors.confirmPassword.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="gap-2 px-6"
                    >
                      {isSubmitting && (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      )}
                      Update password
                    </Button>
                  </div>
                </form>
              )}
            </Subsection>

            <Subsection
              title="Diary encryption"
              description="Zero-knowledge: the key is derived in your browser and never leaves it."
              action={
                isClientEncrypted ? (
                  <StateChip label="Active" tone="accent" />
                ) : (
                  <StateChip label="Server-side" />
                )
              }
            >
              {isClientEncrypted ? (
                <div className="space-y-4">
                  <SettingNote icon={Check} tone="accent">
                    Your entries are encrypted on this device. The server only
                    stores ciphertext and can never read your logs.
                  </SettingNote>
                  <div className="border-border/60 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                    <div className="space-y-0.5">
                      <p className="text-body-small text-foreground font-medium">
                        Recovery key
                      </p>
                      <p className="text-caption max-w-[52ch]">
                        {recoveryCiphertext
                          ? recoveryCreatedAt
                            ? `On file · created ${new Date(recoveryCreatedAt).toLocaleDateString()}`
                            : "A recovery key is on file."
                          : "Not set. Without one, a forgotten Diary Password cannot be reset."}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant={recoveryCiphertext ? "outline" : "default"}
                      size="sm"
                      onClick={() => setShowZKRecoveryModal(true)}
                      disabled={!masterKey}
                    >
                      {recoveryCiphertext ? "Replace key" : "Create key"}
                    </Button>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowZKChangeModal(true)}
                      className="px-6"
                    >
                      Change diary password
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <SettingNote>
                    By default, entries are encrypted on our servers. Enable
                    Diary Encryption to derive a unique decryption key in your
                    browser; your existing entries are migrated to
                    zero-knowledge.
                  </SettingNote>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      onClick={() => setShowZKSetupModal(true)}
                      className="px-6"
                    >
                      Enable zero-knowledge encryption
                    </Button>
                  </div>
                </div>
              )}
            </Subsection>
          </SettingSection>

          {/* ==================== Sync ==================== */}
          <SettingSection
            {...sectionProps("sync")}
            icon={Cloud}
            title="Sync & backup"
            description="Your journal is saved on this device and backed up automatically as an encrypted copy in the cloud."
          >
            <SyncStatusCard plan={resolvedPlan} />
          </SettingSection>

          {/* ==================== Reminders ==================== */}
          <SettingSection
            {...sectionProps("reminders")}
            icon={Bell}
            title="Reminders"
            description="A gentle nudge to write, and a note when a letter arrives."
          >
            <NotificationSettings />
          </SettingSection>

          {/* ==================== Install ==================== */}
          <SettingSection
            {...sectionProps("install")}
            icon={MonitorSmartphone}
            title="Install"
            description="Add Withink to your home screen for full-screen writing, with recently opened pages available offline."
          >
            <InstallAppCard />
          </SettingSection>

          {/* ==================== Appearance ==================== */}
          <SettingSection
            {...sectionProps("appearance")}
            icon={Palette}
            title="Appearance"
            description="Your light and sky, the accent, the type of your journal, and how the page reads."
          >
            <AppearanceSettings plan={resolvedPlan} />
          </SettingSection>

          {/* ==================== Your data ==================== */}
          <SettingSection
            {...sectionProps("data")}
            icon={Cloud}
            title="Your data"
            description="Export everything, restore a journal, review sign-in methods, or end this session."
          >
            <Subsection
              id="data-export"
              title="Export"
              description="A complete, decrypted copy of your journal — yours to keep."
            >
              <DataExportCard />
            </Subsection>

            <Subsection
              title="Import"
              description="Restore entries from a Withink export archive."
            >
              <DataImportCard />
            </Subsection>

            <Subsection title="On this device">
              <LocalDataCard />
            </Subsection>

            <Subsection title="Connected accounts">
              {accountsLoading ? (
                <div
                  className="text-caption flex items-center gap-2 py-2"
                  role="status"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  Checking sign-in methods…
                </div>
              ) : (
                <ul className="border-border/60 divide-border/60 divide-y border-t">
                  <li className="flex items-center justify-between gap-4 py-3">
                    <div className="flex items-center gap-3">
                      <GoogleMark />
                      <div>
                        <p className="text-body-small text-foreground font-medium">
                          Google
                        </p>
                        <p className="text-caption">Single sign-on</p>
                      </div>
                    </div>
                    <StateChip
                      label={isGoogleLinked ? "Connected" : "Not connected"}
                      tone={isGoogleLinked ? "accent" : "neutral"}
                    />
                  </li>
                  <li className="flex items-center justify-between gap-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="text-muted-foreground flex h-5 w-5 items-center justify-center">
                        <User className="h-4 w-4" aria-hidden />
                      </span>
                      <div>
                        <p className="text-body-small text-foreground font-medium">
                          Email &amp; password
                        </p>
                        <p className="text-caption">{user.email}</p>
                      </div>
                    </div>
                    <StateChip
                      label={!isGoogleLinked ? "Connected" : "Not connected"}
                      tone={!isGoogleLinked ? "accent" : "neutral"}
                    />
                  </li>
                </ul>
              )}
            </Subsection>

            <Subsection title="Session">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="text-caption max-w-[56ch]">
                  Signing out ends this session on this device. Your journal
                  stays encrypted and backed up.
                </p>
                <Button
                  variant="outline"
                  onClick={() => setSignOutOpen(true)}
                  className="gap-2"
                >
                  <LogOut className="h-4 w-4" aria-hidden />
                  Sign out
                </Button>
              </div>
              <ConfirmDialog
                open={signOutOpen}
                onOpenChange={setSignOutOpen}
                title="Sign out of your diary?"
                description="Your journal stays encrypted and backed up. You will need your sign-in password — and this device may ask for your Diary Password again — to return."
                confirmLabel="Sign out"
                cancelLabel="Stay signed in"
                pending={signOutPending}
                onConfirm={() => void handleLogout()}
              />
            </Subsection>
          </SettingSection>

          {/* ==================== Plan & billing ==================== */}
          <SettingSection
            {...sectionProps("billing")}
            icon={CreditCard}
            title="Plan & billing"
            description="Your plan, usage limits, and subscription management."
            readout={planReadout}
          >
            <BillingSection />
          </SettingSection>

          {/* ==================== Danger zone — always last ==================== */}
          <SettingSection
            {...sectionProps("danger")}
            icon={TriangleAlert}
            title="Delete account"
            description="Permanently remove your account, journal entries, and uploaded media. This cannot be undone."
            tone="danger"
          >
            <div className="border-destructive/25 flex flex-col items-start justify-between gap-4 rounded-lg border p-5 sm:flex-row sm:items-center">
              <p className="text-caption max-w-[56ch]">
                Everything is erased from our servers, including encrypted
                entries and media. Export an archive first if you want to keep
                anything.
              </p>
              <Button
                variant="destructive"
                onClick={() => setShowDeleteModal(true)}
                className="shrink-0 gap-2"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                Delete account
              </Button>
            </div>
          </SettingSection>
        </div>
      </div>

      {/* ==================== Dialogs ==================== */}
      <DeleteAccountDialog
        open={showDeleteModal}
        onOpenChange={setShowDeleteModal}
        hasCredentialAccount={hasCredentialAccount}
      />

      <ZkSetupDialog
        open={showZKSetupModal}
        onOpenChange={setShowZKSetupModal}
      />

      <ZkChangeDialog
        open={showZKChangeModal}
        onOpenChange={setShowZKChangeModal}
      />

      <ZkRecoveryDialog
        open={showZKRecoveryModal}
        onOpenChange={setShowZKRecoveryModal}
        email={user.email}
        hasRecoveryKey={!!recoveryCiphertext}
      />
    </div>
  );
}

/** Brand mark for the Google row — fixed brand colours, not theme tokens. */
function GoogleMark() {
  return (
    <svg
      className="h-5 w-5 shrink-0"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}
