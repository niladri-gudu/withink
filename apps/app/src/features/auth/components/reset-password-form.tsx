"use client";

import * as React from "react";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { resetPassword } from "@/lib/auth-client";

import {
  resetPasswordSchema,
  type ResetPasswordInput,
} from "../validation/auth";
import {
  AuthPlate,
  ErrorBand,
  FieldLabel,
  fieldInputClass,
  PasswordToggle,
  quietLinkClass,
} from "./auth-plate";

function ResetPasswordFormContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token");

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (data: ResetPasswordInput) => {
    setGlobalError(null);

    if (!token) {
      setGlobalError("Invalid or expired session link");
      toast.error("Invalid reset token.");
      return;
    }

    setIsLoading(true);

    try {
      const res = await resetPassword({
        token,
        newPassword: data.password,
      });

      setIsLoading(false);

      if (res.error) {
        setGlobalError(res.error.message || "Failed to update secret");
        toast.error(res.error.message || "Reset password failed.");
        return;
      }

      toast.success("Security credentials updated. Please sign in.");
      router.push(ROUTES.AUTH.LOGIN);
    } catch (err: unknown) {
      setIsLoading(false);
      const errorMessage =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(errorMessage);
    }
  };

  return (
    <AuthPlate
      title="Choose a new password"
      subtitle="This is the password that signs you into withink. Your Diary Password is unchanged."
      footer={
        <div className="text-center">
          <Link href={ROUTES.AUTH.LOGIN} className={quietLinkClass}>
            Back to sign in
          </Link>
        </div>
      }
    >
      {globalError && (
        <ErrorBand>
          <p className="text-body-small text-destructive font-medium">
            {globalError}
          </p>
          <p className="text-caption text-muted-foreground mt-1">
            Reset links work once and expire after an hour. You can request a
            new one from the{" "}
            <Link
              href={ROUTES.AUTH.FORGOT_PASSWORD}
              className="text-foreground underline decoration-border underline-offset-4"
            >
              forgot password
            </Link>{" "}
            page.
          </p>
        </ErrorBand>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
        <div className="space-y-2">
          <FieldLabel
            htmlFor="password"
            error={errors.password?.message}
            errorId="password-error"
          >
            New password
          </FieldLabel>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              aria-invalid={!!errors.password}
              aria-describedby={errors.password ? "password-error" : undefined}
              className={fieldInputClass(!!errors.password, "pr-16")}
              {...register("password")}
            />
            <PasswordToggle
              shown={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
              labels={{ show: "Show", hide: "Hide" }}
            />
          </div>
        </div>

        <div className="space-y-2">
          <FieldLabel
            htmlFor="confirmPassword"
            error={errors.confirmPassword?.message}
            errorId="confirm-password-error"
          >
            Confirm password
          </FieldLabel>
          <div className="relative">
            <Input
              id="confirmPassword"
              type={showConfirm ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Repeat the new password"
              aria-invalid={!!errors.confirmPassword}
              aria-describedby={
                errors.confirmPassword ? "confirm-password-error" : undefined
              }
              className={fieldInputClass(!!errors.confirmPassword, "pr-16")}
              {...register("confirmPassword")}
            />
            <PasswordToggle
              shown={showConfirm}
              onToggle={() => setShowConfirm(!showConfirm)}
              labels={{ show: "Show", hide: "Hide" }}
            />
          </div>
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
          {isLoading ? "Updating…" : "Update password"}
        </Button>
      </form>
    </AuthPlate>
  );
}

export function ResetPasswordForm() {
  return (
    <Suspense
      fallback={
        <AuthPlate title="Choose a new password">
          <div className="flex items-center gap-2.5 py-6">
            <Loader2 className="text-muted-foreground h-4 w-4 animate-spin" />
            <span className="text-body-small text-muted-foreground">
              Checking your reset link…
            </span>
          </div>
        </AuthPlate>
      }
    >
      <ResetPasswordFormContent />
    </Suspense>
  );
}
