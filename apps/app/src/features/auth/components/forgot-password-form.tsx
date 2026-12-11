"use client";

import * as React from "react";
import { useState } from "react";
import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { requestPasswordReset } from "@/lib/auth-client";

import {
  forgotPasswordSchema,
  type ForgotPasswordInput,
} from "../validation/auth";
import {
  AuthPlate,
  FieldLabel,
  fieldInputClass,
  quietLinkClass,
} from "./auth-plate";

export function ForgotPasswordForm() {
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: "",
    },
  });

  const onSubmit = async (data: ForgotPasswordInput) => {
    setIsLoading(true);

    try {
      const res = await requestPasswordReset({
        email: data.email,
        redirectTo: ROUTES.AUTH.RESET_PASSWORD,
      });

      setIsLoading(false);

      if (res.error) {
        setError("email", { message: res.error.message || "Recovery failed" });
        toast.error(res.error.message || "Failed to request password reset.");
        return;
      }

      setRegisteredEmail(data.email);
      setSent(true);
      toast.success("Instructions dispatched. Check your inbox.");
    } catch (err: unknown) {
      setIsLoading(false);
      const errorMessage =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(errorMessage);
    }
  };

  const backToSignIn = (
    <Link href={ROUTES.AUTH.LOGIN} className={quietLinkClass}>
      Back to sign in
    </Link>
  );

  if (sent) {
    return (
      <AuthPlate
        title="Check your inbox."
        subtitle="If an account exists for this address, a reset link is on its way."
        readout={<span>Action pending / Password reset</span>}
        footer={
          <div className="text-center">
            <span className="text-body-small text-muted-foreground">
              Remembered it?{" "}
            </span>
            {backToSignIn}
          </div>
        }
      >
        <div className="space-y-2">
          <span className="text-label text-muted-foreground">Sent to</span>
          <p className="text-body text-foreground break-all">{registeredEmail}</p>
        </div>
        <p className="text-body-small text-muted-foreground">
          The link expires in 1 hour. Your diary and its encryption stay exactly
          as they are until you set a new password.
        </p>
      </AuthPlate>
    );
  }

  return (
    <AuthPlate
      title="Reset your password"
      subtitle="We'll email a link to set a new sign-in password."
      footer={<div className="text-center">{backToSignIn}</div>}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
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

        <Button
          type="submit"
          size="lg"
          className="h-11 w-full"
          disabled={isLoading}
        >
          {isLoading && (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" />
          )}
          {isLoading ? "Sending…" : "Send reset link"}
        </Button>
      </form>

      <p className="text-caption text-muted-foreground">
        Your Diary Password is separate and is never sent to us — this only
        changes the password that signs you in.
      </p>
    </AuthPlate>
  );
}
