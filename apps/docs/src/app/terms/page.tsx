import type { Metadata } from "next";
import Link from "next/link";

import { SUPPORT_EMAIL } from "@/config/site";
import { registerUrl } from "@/config/env";
import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Terms",
  description:
    "The terms that govern your use of withink., including data ownership, portability, encryption responsibility, and acceptable use.",
  alternates: {
    canonical: "/terms",
  },
};

const LAST_UPDATED = "November 28, 2026";

const sectionTitle =
  "text-foreground text-h3 mx-0 mt-0 border-border border-t pt-7";
const strong = "text-foreground font-semibold";

export default function TermsPage() {
  const ctaHref = registerUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={ctaHref} />
      <ReadingPage
        title="The agreement between us."
        intro={
          <p>
            Plain language, kept short. By using withink. you agree to the
            terms below.
          </p>
        }
        meta={
          <>
            <span>Terms of service</span>
            <span aria-hidden="true">/</span>
            <span>Updated {LAST_UPDATED}</span>
          </>
        }
      >
        <div className="space-y-5">
          <h2 id="account" className={sectionTitle}>
            1. Your account
          </h2>
          <p>
            You need an account to keep a diary. Keep your login credentials and
            your Diary Password secure — you are responsible for activity under
            your account. You must be at least 13 years old to use withink.
          </p>

          <h2 id="your-content" className={sectionTitle}>
            2. Your content
          </h2>
          <p>
            Everything you write and upload is yours. You keep full ownership of
            all text and media you create. You grant us only the narrow
            permission needed to store and sync your encrypted content so the
            service can work.
          </p>

          <h2 id="encryption" className={sectionTitle}>
            3. Encryption and your password
          </h2>
          <p>
            Your journal is encrypted in your browser with a key derived from
            your Diary Password. We never receive that password or the
            encryption key. When you set up a Diary Password you also create a
            recovery key, which we never receive either; we store only a wrapped
            copy and a one-way hash.{" "}
            <strong className={strong}>
              You are responsible for keeping your Diary Password and recovery
              key safe. If you lose both, we cannot recover your entries.
            </strong>
          </p>

          <h2 id="export" className={sectionTitle}>
            4. Export and closing your account
          </h2>
          <p>
            You can export your journal at any time as plain text files in a ZIP
            archive, and you can delete entries or close your account whenever
            you like. When you close your account we permanently delete your
            content.
          </p>

          <h2 id="billing" className={sectionTitle}>
            5. Plans and billing
          </h2>
          <p>
            Writing, reading, and editing your past entries are free, and every
            plan includes automatic encrypted cloud backup. Paid plans add
            memory, storage, and encrypted sync across more devices.
            Subscriptions renew until cancelled; payments are processed by our
            merchant of record.
            Downgrading never locks away content you already created — only new
            actions follow the new plan&apos;s limits.
          </p>

          <h2 id="acceptable-use" className={sectionTitle}>
            6. Acceptable use
          </h2>
          <p>
            Use withink. lawfully and for its intended purpose. Do not attempt
            to break the service, access other people&apos;s accounts, or abuse
            the infrastructure. We may suspend accounts that put other users or
            the service at risk.
          </p>

          <h2 id="availability" className={sectionTitle}>
            7. Availability
          </h2>
          <p>
            We work to keep the service available and your data safe, but it is
            provided &ldquo;as is&rdquo; without warranties. Keep your own
            exports of anything you could not bear to lose.
          </p>

          <h2 id="changes" className={sectionTitle}>
            8. Changes and contact
          </h2>
          <p>
            We may update these terms; material changes will appear here with a
            new date. Questions? Email{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-accent underline-offset-4 hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            or see our{" "}
            <Link
              href="/privacy"
              className="text-accent underline-offset-4 hover:underline"
            >
              privacy policy
            </Link>
            .
          </p>
        </div>
      </ReadingPage>
      <SiteFooter ctaHref={ctaHref} />
    </div>
  );
}
