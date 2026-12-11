"use client";

import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2, Mail } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { authClient, signUp } from "@/lib/auth-client";

import { checkIdentityExists } from "../actions/auth";
import { registerSchema, type RegisterInput } from "../validation/auth";
import {
  AuthPlate,
  fieldInputClass,
  FieldLabel,
  OrDivider,
  PasswordToggle,
  quietLinkClass,
  SuccessNote,
} from "./auth-plate";
import { GoogleOAuthButton } from "./google";

// Survives a refresh of the "Check your inbox" pending card. Session-scoped so
// it disappears when the tab closes.
const PENDING_EMAIL_KEY = "withink.pendingVerificationEmail";

function readPendingEmail(): string {
  if (typeof window === "undefined") return "";
  try {
    return sessionStorage.getItem(PENDING_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

function writePendingEmail(email: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (email) sessionStorage.setItem(PENDING_EMAIL_KEY, email);
    else sessionStorage.removeItem(PENDING_EMAIL_KEY);
  } catch {
    // Private mode / storage disabled — the card just won't survive refresh.
  }
}

export function RegisterForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Seeded from sessionStorage so the "Check your inbox" card survives a
  // refresh. sessionStorage is empty on the server, so the first client render
  // matches the server and the pending card appears after hydration.
  const [pendingEmail, setPendingEmail] = useState(readPendingEmail);
  const [verifyPending, setVerifyPending] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendNote, setResendNote] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const { data: session, isPending: isSessionPending } =
    authClient.useSession();
  const showVerifyPending = verifyPending || pendingEmail !== "";

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
    },
  });

  const onSubmit = async (data: RegisterInput) => {
    setIsLoading(true);

    try {
      // 1. Verify if email exists
      const exists = await checkIdentityExists(data.email);
      if (exists) {
        setIsLoading(false);
        setError("email", {
          message: "An account already exists for this email",
        });
        return;
      }

      // 2. Perform signUp
      const res = await signUp.email({
        name: data.name,
        email: data.email,
        password: data.password,
      });

      setIsLoading(false);

      if (res.error) {
        toast.error(
          res.error.message ||
            "We couldn't create your account. Please try again.",
        );
        return;
      }

      setPendingEmail(data.email);
      writePendingEmail(data.email);
      setResendNote(null);
      setVerifyPending(true);
      toast.success("Account created. Check your inbox to verify your email.");
    } catch (err: unknown) {
      setIsLoading(false);
      const errorMessage =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(errorMessage);
    }
  };

  /**
   * Resend the verification email.
   *
   * Better Auth's `sendVerificationEmail({ email })` needs an active session
   * for the same address (`src/lib/auth.ts` -> `emailVerification`), which a
   * brand-new sign-up does not have (`autoSignIn: false`). Rather than guess
   * at an unauthenticated endpoint, the control is only offered once the
   * session is known and matches the pending email; otherwise we explain that
   * the user has to sign in first.
   */
  const sessionEmail = session?.user?.email?.toLowerCase() ?? null;
  const canResend =
    !isSessionPending &&
    sessionEmail !== null &&
    sessionEmail === pendingEmail.toLowerCase();

  const handleResend = async () => {
    if (isResending || !canResend) return;
    setIsResending(true);
    setResendNote(null);
    try {
      const res = await authClient.sendVerificationEmail({
        email: pendingEmail,
        callbackURL: ROUTES.AUTH.VERIFIED,
      });

      if (res.error) {
        setResendNote({
          tone: "error",
          message:
            res.error.message ||
            "Could not resend the email. Please try again shortly.",
        });
        return;
      }
      setResendNote({
        tone: "success",
        message: "A fresh verification link is on its way.",
      });
    } catch (err: unknown) {
      setResendNote({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Could not resend the email. Please try again shortly.",
      });
    } finally {
      setIsResending(false);
    }
  };

  const handleStartOver = () => {
    writePendingEmail(null);
    setPendingEmail("");
    setVerifyPending(false);
    setResendNote(null);
  };

  if (showVerifyPending) {
    return (
      <AuthPlate
        title="Check your inbox."
        subtitle="We sent a verification link to confirm this address. Then sign in and choose the Diary Password that encrypts your entries."
        readout={<span>Action pending / Email verification</span>}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="ghost"
              onClick={handleStartOver}
              className="text-muted-foreground hover:text-foreground text-body-small h-auto px-0 py-1"
            >
              Change details
            </Button>
            <Link
              href={ROUTES.AUTH.LOGIN}
              onClick={() => writePendingEmail(null)}
              className={quietLinkClass}
            >
              Go to sign in
            </Link>
          </div>
        }
      >
        <div className="space-y-2">
          <span className="text-label text-muted-foreground">Sent to</span>
          <p className="text-body text-foreground flex items-start gap-2.5 break-all">
            <Mail
              aria-hidden="true"
              className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0"
            />
            {pendingEmail}
          </p>
        </div>

        <p className="text-body-small text-muted-foreground">
          It can take a minute to arrive — check the spam folder if it
          doesn&apos;t. The link expires after 24 hours.
        </p>

        <div className="border-border text-readout text-muted-foreground space-y-1.5 border-t pt-4">
          <p>Next: verify email → sign in → choose a Diary Password → write.</p>
        </div>

        {canResend ? (
          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleResend}
              disabled={isResending}
              className="h-10 w-full bg-transparent"
            >
              {isResending ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
              ) : null}
              {isResending ? "Sending…" : "Resend email"}
            </Button>
            {resendNote?.tone === "success" && (
              <SuccessNote>{resendNote.message}</SuccessNote>
            )}
            {resendNote?.tone === "error" && (
              <p
                role="status"
                aria-live="polite"
                className="text-caption text-destructive"
              >
                {resendNote.message}
              </p>
            )}
          </div>
        ) : (
          <p className="text-caption text-muted-foreground">
            {/* Resend needs an active session for this email; new sign-ups
                have none (autoSignIn is off). */}
            To resend the link, sign in with this email first.
          </p>
        )}
      </AuthPlate>
    );
  }

  return (
    <AuthPlate
      title="Create your diary"
      subtitle="One dated entry a day. After you sign in, you'll choose a Diary Password to encrypt it on your device."
      footer={
        <p className="text-body-small text-muted-foreground text-center">
          Already have an account?{" "}
          <Link href={ROUTES.AUTH.LOGIN} className={quietLinkClass}>
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <div className="space-y-2">
          <FieldLabel
            htmlFor="name"
            error={errors.name?.message}
            errorId="name-error"
          >
            Name
          </FieldLabel>
          <Input
            id="name"
            autoComplete="name"
            placeholder="How should we address you?"
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "name-error" : undefined}
            className={fieldInputClass(!!errors.name)}
            {...register("name")}
          />
        </div>

        <div className="space-y-2">
          <FieldLabel
            htmlFor="email"
            error={errors.email?.message}
            errorId="email-error"
          >
            Email
          </FieldLabel>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "email-error" : undefined}
            className={fieldInputClass(!!errors.email)}
            {...register("email")}
          />
        </div>

        <div className="space-y-2">
          <FieldLabel
            htmlFor="password"
            error={errors.password?.message}
            errorId="password-error"
          >
            Password
          </FieldLabel>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              aria-invalid={!!errors.password}
              aria-describedby={
                errors.password ? "password-error" : "password-hint"
              }
              className={fieldInputClass(!!errors.password, "pr-16")}
              {...register("password")}
            />
            <PasswordToggle
              shown={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
              labels={{ show: "Show", hide: "Hide" }}
            />
          </div>
          <p id="password-hint" className="text-caption text-muted-foreground">
            This signs you in. The Diary Password that encrypts your entries is
            chosen separately, after sign-in.
          </p>
        </div>

        <Button
          type="submit"
          size="lg"
          className="h-11 w-full"
          disabled={isLoading}
        >
          {isLoading && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
          )}
          {isLoading ? "Creating your diary…" : "Create account"}
        </Button>
      </form>

      <OrDivider label="or" />

      <GoogleOAuthButton
        callbackURL={ROUTES.APP.DASHBOARD}
        formDisabled={isLoading}
      />
    </AuthPlate>
  );
}
