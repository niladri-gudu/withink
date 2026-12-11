"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import { Input } from "@withink/ui/input";
import { Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { ROUTES } from "@/constants/routes";
import { signIn } from "@/lib/auth-client";

import { loginSchema, type LoginInput } from "../validation/auth";
import {
  AuthPlate,
  fieldInputClass,
  FieldLabel,
  OrDivider,
  PasswordToggle,
  quietLinkClass,
} from "./auth-plate";
import { GoogleOAuthButton } from "./google";

export function LoginForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
    setError,
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (data: LoginInput) => {
    setIsLoading(true);

    try {
      const res = await signIn.email({
        email: data.email,
        password: data.password,
      });

      setIsLoading(false);

      if (res.error) {
        if (res.error.status === 401) {
          // One message, announced once. Saying something different on each
          // field produced two competing alerts and an ambiguous "Check
          // password" that never said the password was wrong.
          setError("email", { message: "Email or password is incorrect" });
        } else {
          toast.error(res.error.message || "Authentication failed");
        }
        return;
      }

      router.refresh();
      router.push(ROUTES.APP.DASHBOARD);
    } catch (err: unknown) {
      setIsLoading(false);
      const errorMessage =
        err instanceof Error ? err.message : "An unexpected error occurred.";
      toast.error(errorMessage);
    }
  };

  return (
    <AuthPlate
      title="Sign in"
      subtitle="Your entries are sealed with a key only you hold. Sign in to reach your device's copy."
      footer={
        <p className="text-body-small text-muted-foreground text-center">
          New to withink?{" "}
          <Link href={ROUTES.AUTH.REGISTER} className={quietLinkClass}>
            Create a diary
          </Link>
        </p>
      }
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
              autoComplete="current-password"
              placeholder="Your password"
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
          <div className="flex justify-end">
            <Link
              href={ROUTES.AUTH.FORGOT_PASSWORD}
              className="text-caption text-muted-foreground hover:text-foreground focus-visible:ring-ring hover:decoration-border rounded-sm underline decoration-transparent underline-offset-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              Forgot password?
            </Link>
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
          {isLoading ? "Signing in…" : "Sign in"}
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
