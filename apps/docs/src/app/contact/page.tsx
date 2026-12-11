"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Copy,
  Mail,
  MessageSquare,
  Send,
} from "lucide-react";

import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { cn } from "@withink/utils";

import { appUrl, registerUrl } from "@/config/env";
import { SOCIAL_LINKS, SUPPORT_EMAIL } from "@/config/site";
import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

const labelClass = "text-foreground text-readout block";
const inputClass =
  "border-input bg-card text-foreground placeholder:text-muted-foreground focus-visible:ring-ring mt-2 h-11 w-full rounded-md border px-3 text-body transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";
const asideLink =
  "text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 text-body-small transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none";

export default function ContactPage() {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [status, setStatus] = React.useState<"idle" | "opening">("idle");
  const [copied, setCopied] = React.useState(false);
  const copyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctaHref = registerUrl();

  React.useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be unavailable (insecure context); the address stays visible.
    }
  };

  // No fake network call: hand the message to the visitor's own mail app.
  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;

    const subject = `withink. contact — ${name.trim()}`;
    const body = [
      `From: ${name.trim()} <${email.trim()}>`,
      "",
      message.trim(),
    ].join("\n");
    const mailto = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`;

    setStatus("opening");
    window.location.href = mailto;
  };

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={ctaHref} />
      <ReadingPage
        title="Say hello."
        intro={
          <p>
            Feedback, a bug, a question — send it over. Prefer writing your own
            email? Just write to us directly.
          </p>
        }
        meta={
          <>
            <span>Reach out</span>
            <span aria-hidden="true">/</span>
            <span>{SUPPORT_EMAIL}</span>
          </>
        }
        className="max-w-6xl"
      >
        <div className="mt-8 grid gap-12 font-sans lg:grid-cols-[minmax(0,1fr)_minmax(0,0.7fr)] lg:gap-16">
          {/* Contact form (opens the visitor's mail app) */}
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className={labelClass} htmlFor="name">
                Your name
              </label>
              <input
                id="name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className={inputClass}
                placeholder="Your name"
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="email">
                Your email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                spellCheck={false}
                className={inputClass}
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="message">
                Your message
              </label>
              <textarea
                id="message"
                required
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                autoComplete="off"
                className={cn(inputClass, "h-auto resize-y py-3 leading-relaxed")}
                placeholder="How can we help?"
              />
            </div>

            <Button
              type="submit"
              className="bg-accent text-accent-foreground hover:bg-accent/90 h-11 w-full gap-2 sm:w-auto sm:px-6"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
              Open in email app
            </Button>

            <p
              role="status"
              aria-live="polite"
              className="text-muted-foreground text-body-small min-h-5"
            >
              {status === "opening" ? (
                <>
                  Opening your mail app… If nothing happens, email{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="text-accent underline-offset-4 hover:underline"
                  >
                    {SUPPORT_EMAIL}
                  </a>{" "}
                  directly.
                </>
              ) : (
                "This opens a draft in your own email app — nothing is sent from this page."
              )}
            </p>
          </form>

          {/* Direct contacts */}
          <aside className="space-y-8">
            <section aria-labelledby="direct-support" className="space-y-3">
              <h2
                id="direct-support"
                className="text-foreground text-title flex items-center gap-2"
              >
                <Mail
                  aria-hidden="true"
                  className="text-muted-foreground h-4 w-4"
                />
                Direct support
              </h2>
              <p className="text-muted-foreground text-body-small">
                Email us directly anytime:
              </p>
              <div className="border-border bg-card flex items-center justify-between gap-2 rounded-md border py-1 pr-1 pl-3">
                <span className="text-foreground text-body truncate font-medium select-all">
                  {SUPPORT_EMAIL}
                </span>
                <IconButton
                  type="button"
                  variant="ghost"
                  onClick={handleCopyEmail}
                  aria-label="Copy support email address"
                  className="text-muted-foreground hover:text-foreground shrink-0"
                >
                  {copied ? (
                    <Check aria-hidden="true" className="text-accent h-4 w-4" />
                  ) : (
                    <Copy aria-hidden="true" className="h-4 w-4" />
                  )}
                </IconButton>
              </div>
              <p aria-live="polite" className="sr-only">
                {copied ? "Support email copied to clipboard" : ""}
              </p>
            </section>

            <section
              aria-labelledby="member"
              className="border-border space-y-3 border-t pt-8"
            >
              <h2
                id="member"
                className="text-foreground text-title flex items-center gap-2"
              >
                <MessageSquare
                  aria-hidden="true"
                  className="text-muted-foreground h-4 w-4"
                />
                Already a member?
              </h2>
              <p className="text-muted-foreground text-body-small">
                Signed in? The in-app feedback form is the fastest way to reach
                us from inside your journal.
              </p>
              <a
                href={`${appUrl()}/feedback`}
                className="text-accent focus-visible:ring-ring inline-flex min-h-11 items-center gap-1 rounded-sm text-body font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Open in-app feedback
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </a>
            </section>

            <section
              aria-labelledby="social"
              className="border-border space-y-1 border-t pt-8"
            >
              <h2 id="social" className="text-foreground text-title">
                Elsewhere
              </h2>
              <ul className="flex flex-col">
                <li>
                  <a
                    href={SOCIAL_LINKS.x}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={asideLink}
                  >
                    X: @withinkme
                    <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
                <li>
                  <a
                    href={SOCIAL_LINKS.github}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={asideLink}
                  >
                    GitHub: @withinkme
                    <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
                <li>
                  <Link href="/faq" className={asideLink}>
                    Read the FAQ
                  </Link>
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </ReadingPage>
      <SiteFooter ctaHref={ctaHref} />
    </div>
  );
}
