import type { Metadata } from "next";
import Link from "next/link";

import { SUPPORT_EMAIL } from "@/config/site";
import { registerUrl } from "@/config/env";
import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "How withink. protects your journal: zero-knowledge, client-side encryption, no ad tracking, and a plain-spoken list of what we do collect.",
  alternates: {
    canonical: "/privacy",
  },
};

const LAST_UPDATED = "November 28, 2026";

const sectionTitle =
  "text-foreground text-h3 mx-0 mt-0 border-border border-t pt-7";
const strong = "text-foreground font-semibold";
const list = "list-disc space-y-3 pl-5 marker:text-accent";

export default function PrivacyPage() {
  const ctaHref = registerUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={ctaHref} />
      <ReadingPage
        title="Your pages are yours alone."
        intro={
          <p>
            Privacy is not a compliance checkbox here — it is why we built this
            diary. This page says plainly what we collect, what we don&apos;t,
            and who helps us run the service.
          </p>
        }
        meta={
          <>
            <span>Privacy philosophy</span>
            <span aria-hidden="true">/</span>
            <span>Updated {LAST_UPDATED}</span>
          </>
        }
      >
        <div className="space-y-5">
          <h2 id="protection" className={sectionTitle}>
            1. How your journal is protected
          </h2>
          <p>
            withink. uses{" "}
            <strong className={strong}>
              client-side, zero-knowledge encryption
            </strong>
            . Your entries are encrypted in your browser using a key derived
            from your Diary Password. That key never leaves your device, and the
            server only ever receives ciphertext — it cannot decrypt or read
            your pages.
          </p>
          <p>
            In plain terms: we hold no recovery key — you hold one — and we have
            no way to read your journal. Your recovery key can reset your Diary
            Password; the server keeps only a wrapped copy and a one-way hash,
            never the key itself. That protects you from us, from a breach of
            our database, and from anyone who gains access to your account.{" "}
            <Link
              href="/faq"
              className="text-accent underline-offset-4 hover:underline"
            >
              See what happens if you forget your password
            </Link>
            .
          </p>

          <h2 id="collect" className={sectionTitle}>
            2. What we collect
          </h2>
          <ul className={list}>
            <li>
              <strong className={strong}>Account details</strong> — your email
              address, plus your display name and password hash (or a signed
              Google identity if you sign in with Google).
            </li>
            <li>
              <strong className={strong}>Encrypted journal content</strong> —
              ciphertext for your entries, letters, and photos, plus the
              non-secret metadata needed to sync them (dates, sizes, sync
              timestamps).
            </li>
            <li>
              <strong className={strong}>Billing status</strong> — whether your
              plan is Free, Plus, or Pro. Card details are handled entirely by
              our payment provider; they never reach our servers.
            </li>
            <li>
              <strong className={strong}>Essential cookies</strong> — a session
              cookie that keeps you signed in, a theme cookie that remembers
              light or dark, and a few small preference cookies that keep the
              app working on your device. None is used for advertising.
            </li>
          </ul>
          <p>
            Your encrypted journal is backed up to the cloud automatically on
            every plan, so it can be restored on your device. Backups hold only
            ciphertext and the non-secret metadata needed to sync.
          </p>
          <p>
            We do <strong className={strong}>not</strong> run advertising
            networks, ad trackers, or data brokers, and we do not sell or rent
            your data. We use privacy-respecting performance and error
            monitoring; your journal content is encrypted and is never included.
          </p>

          <h2 id="providers" className={sectionTitle}>
            3. Who helps us run the service
          </h2>
          <p>
            We use a small set of service providers (subprocessors) to operate
            withink. Each is bound to use data only on our behalf:
          </p>
          <ul className={list}>
            <li>
              <strong className={strong}>Hosting and database</strong> — our
              cloud host runs the application and a MongoDB database that stores
              your account and encrypted content.
            </li>
            <li>
              <strong className={strong}>Cloudflare R2</strong> — object storage
              for encrypted photos and attachments.
            </li>
            <li>
              <strong className={strong}>Better Auth</strong> — the open source
              authentication library that manages sign-in sessions.
            </li>
            <li>
              <strong className={strong}>Google Sign-In</strong> — only if you
              choose to sign in with Google; we then receive your email and
              basic profile.
            </li>
            <li>
              <strong className={strong}>Payment processor</strong> — our
              merchant of record handles billing when you subscribe.
            </li>
          </ul>

          <h2 id="cookies" className={sectionTitle}>
            4. Cookies
          </h2>
          <p>
            We set only functional cookies: a session cookie that keeps you
            signed in, a theme cookie that remembers your light or dark
            preference, and a few small preference cookies that keep the app
            working on your device. You can clear them any time in your browser;
            clearing the session cookie signs you out.
          </p>

          <h2 id="retention" className={sectionTitle}>
            5. Retention
          </h2>
          <p>
            We keep your account and encrypted content for as long as your
            account is active. Deleting an entry removes it from the active
            database promptly; a short-lived deletion marker lets your other
            devices learn about the change, then it is cleared. When you close
            your account, we delete your content from the active service,
            including your stored photos.
          </p>
          <p>
            Limited encrypted backups are kept for a short retention period so
            we can restore the service after a failure. A deleted entry or
            account can therefore remain in those backups until it ages out of
            the backup cycle, which is currently measured in days rather than
            months. Those backups hold only ciphertext and non-secret metadata:
            without the keys on your device, neither we nor anyone else can read
            them. Before any restored backup is returned to service, deletions
            are reconciled so your deleted content does not reappear.
          </p>

          <h2 id="export" className={sectionTitle}>
            6. Export and deletion
          </h2>
          <p>
            You can export your whole journal at any time as plain text files in
            a ZIP archive. You can also delete individual entries, or close your
            account entirely. Because encryption keys live only on your devices,
            the service side holds nothing but ciphertext to delete.
          </p>

          <h2 id="children" className={sectionTitle}>
            7. Children
          </h2>
          <p>
            withink. is not directed at children under 13, and we do not
            knowingly collect their data.
          </p>

          <h2 id="changes" className={sectionTitle}>
            8. Changes and contact
          </h2>
          <p>
            If this policy changes materially we will note it here with a new
            date. Questions or concerns? Email us at{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-accent underline-offset-4 hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            or use the{" "}
            <Link
              href="/contact"
              className="text-accent underline-offset-4 hover:underline"
            >
              contact page
            </Link>
            .
          </p>
        </div>
      </ReadingPage>
      <SiteFooter ctaHref={ctaHref} />
    </div>
  );
}
