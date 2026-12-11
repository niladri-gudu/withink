"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@withink/ui/button";
import { ArrowRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";

import { AuthPlate, quietLinkClass } from "./auth-plate";

/**
 * Landed here from the Better Auth `/verify-email` redirect
 * (`callbackURL=/verified`, see `sendVerificationEmail` in `src/lib/auth.ts`).
 *
 * Better Auth appends `?error=<code>` to the callback URL whenever the token is
 * rejected (TOKEN_EXPIRED, INVALID_TOKEN, USER_NOT_FOUND, INVALID_USER). A
 * token can also be spent by this page itself (e.g. an inbox client
 * preview-fetches the link), in which case the user arrives with no params
 * even though the account is verified — so that case is only shown as a
 * softer, "likely already verified" state, never as a fresh confirmation.
 */
export function VerifiedContent() {
  const searchParams = useSearchParams();
  const errorCode = searchParams.get("error");

  return (
    <AuthPlate
      title={errorCode ? "This link is invalid or expired." : "Email verified."}
      subtitle={
        errorCode
          ? "Verification links work once and expire after 24 hours."
          : "Your address is confirmed. Sign in, choose your Diary Password, then write your first entry."
      }
    >
      {errorCode ? (
        <InvalidLinkState errorCode={errorCode} />
      ) : (
        <AlreadyVerifiedState />
      )}
    </AuthPlate>
  );
}

function InvalidLinkState({ errorCode }: { errorCode: string }) {
  return (
    <>
      <div role="alert" className="space-y-2">
        <p className="text-body text-muted-foreground">
          Sign in and we may send a fresh link, or start again if you never
          finished registering.
        </p>
        <p className="text-readout text-muted-foreground">
          Reference / {errorCode}
        </p>
      </div>

      <div className="space-y-4">
        <Button asChild size="lg" className="h-11 w-full">
          <Link href={ROUTES.AUTH.LOGIN}>
            Sign in to request a new link
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <p className="text-body-small text-muted-foreground text-center">
          Never finished?{" "}
          <Link href={ROUTES.AUTH.REGISTER} className={quietLinkClass}>
            Create a new account
          </Link>
        </p>
      </div>
    </>
  );
}

function AlreadyVerifiedState() {
  return (
    <>
      <p className="text-body text-muted-foreground">
        You can go straight to your journal. If you clicked the link more than
        once, this just means it has already been used — nothing is wrong.
      </p>

      <div className="space-y-4">
        <Button asChild size="lg" className="h-11 w-full">
          <Link href={ROUTES.APP.DASHBOARD}>
            Open your journal
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
        <p className="text-body-small text-muted-foreground text-center">
          <a href={ROUTES.PUBLIC.HOME} className={quietLinkClass}>
            Return home
          </a>
        </p>
      </div>
    </>
  );
}
