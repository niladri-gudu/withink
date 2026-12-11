import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@withink/ui/button";

import { registerUrl } from "@/config/env";
import { FaqAccordion } from "@/components/faq-accordion";
import { JsonLd } from "@/components/json-ld";
import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "Straight answers about withink.: encryption and privacy, how your recovery key resets a forgotten Diary Password, exporting your journal, pricing, offline use, and more.",
  alternates: {
    canonical: "/faq",
  },
};

interface FaqItem {
  id: string;
  question: string;
  /** Plain-text answer for JSON-LD (no JSX). */
  answer: string;
  body: React.ReactNode;
}

const FAQS: FaqItem[] = [
  {
    id: "read-entries",
    question: "Can withink read my entries?",
    answer:
      "No. Your journal is encrypted in your browser with a key derived from your Diary Password, and that key never leaves your device. The server stores only ciphertext, so withink — and anyone who might breach its database — cannot read your entries.",
    body: (
      <p>
        No. Your journal is encrypted in your browser with a key derived from
        your Diary Password, and that key never leaves your device. The server
        stores only ciphertext — so withink, and anyone who broke into our
        database, cannot read your entries.
      </p>
    ),
  },
  {
    id: "forgot-password",
    question: "What happens if I forget my Diary Password?",
    answer:
      "You reset it with your recovery key. When you set your Diary Password, you also create a recovery key — 32 characters you save yourself. Withink holds no usable recovery key: the server keeps only a wrapped copy and a one-way hash, so we cannot read your journal. Enter your recovery key on the unlock screen to choose a new Diary Password; every entry stays encrypted and readable. If you lose both your Diary Password and your recovery key, nobody, including us, can recover your entries.",
    body: (
      <p>
        You reset it with your recovery key. When you set up your Diary
        Password, you also create a recovery key — 32 characters you save
        yourself. We hold no usable recovery key: the server keeps only a
        wrapped copy and a one-way hash, so we cannot read your journal. On the
        unlock screen, choose &ldquo;Forgot your Diary Password?&rdquo;, enter
        your recovery key, and set a new one — every entry stays encrypted and
        readable. If you lose both your Diary Password and your recovery key,
        nobody, including us, can recover your entries.
      </p>
    ),
  },
  {
    id: "export",
    question: "Can I export my journal?",
    answer:
      "Yes. You can export your whole journal at any time as plain text files in a ZIP archive, along with your photos and letters. There is no lock-in and no export fee.",
    body: (
      <p>
        Yes. Export your whole journal at any time as plain text files in a ZIP
        archive, along with your photos and letters. No lock-in, no export fee.
      </p>
    ),
  },
  {
    id: "free",
    question: "Is withink free?",
    answer:
      "Writing, reading, and editing your past entries are free forever. Every plan includes automatic encrypted cloud backup. Paid plans add longer memory, more photo storage, and encrypted sync across more devices, but they never lock away what you already created.",
    body: (
      <p>
        Writing, reading, and editing your past entries are free forever. Every
        plan includes automatic encrypted cloud backup. Paid plans add longer
        memory, more photo storage, and encrypted sync across more devices — but
        they never lock away what you already created. See{" "}
        <Link href="/pricing">pricing</Link>.
      </p>
    ),
  },
  {
    id: "one-a-day",
    question: "How does one-entry-a-day work?",
    answer:
      "Each day has one page. You write your entry for the day, and recent days can be filled in up to your plan's backfill window. The limit is there to keep the habit gentle rather than to hide anything — every page stays yours to read and edit.",
    body: (
      <p>
        Each day has one page. You write the entry for today, and recent days
        can be filled in up to your plan&apos;s backfill window. The limit keeps
        the habit gentle rather than a backlog to clear — every page stays yours
        to read and edit.
      </p>
    ),
  },
  {
    id: "offline",
    question: "Does it work offline?",
    answer:
      "Yes. Pages you have recently opened reopen on this device without a connection, and you can keep reading and writing locally. A page this device has never opened needs one online visit first, and pages created before zero-knowledge encryption may also need a connection. Changes sync to your encrypted backup once you are back online.",
    body: (
      <p>
        Yes. Pages you have recently opened reopen on this device without a
        connection, and you can keep reading and writing locally. A page this
        device has never opened needs one online visit first, and pages created
        before zero-knowledge encryption may also need a connection. Changes
        sync to your encrypted backup once you&apos;re back online.
      </p>
    ),
  },
  {
    id: "devices",
    question: "How many devices can I use?",
    answer:
      "Free keeps one device signed in at a time, and your automatic encrypted backup lets you restore your journal on a replacement device. Plus allows three devices and Pro unlimited, with encrypted sync between them.",
    body: (
      <p>
        Free keeps one device signed in at a time, and your automatic encrypted
        backup lets you restore your journal on a replacement device. Plus
        allows three devices and Pro unlimited, with encrypted sync between
        them. See <Link href="/pricing">pricing</Link>.
      </p>
    ),
  },
  {
    id: "tracking",
    question: "Do you track me or show ads?",
    answer:
      "No advertising networks and no selling your data. We use privacy-respecting performance and error monitoring; your journal content is encrypted and never included.",
    body: (
      <p>
        No. There are no advertising networks, ad trackers, or data brokers. We
        use privacy-respecting performance and error monitoring so the app stays
        reliable; your journal content is encrypted on your device and is never
        included. Read the <Link href="/privacy">privacy page</Link> for the
        full list of cookies and providers.
      </p>
    ),
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

export default function FaqPage() {
  const ctaHref = registerUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={faqJsonLd} />
      <SiteHeader ctaHref={ctaHref} />
      <ReadingPage
        title="Questions, answered honestly."
        intro={
          <p>
            The short version, without marketing gloss. Anything unclear?{" "}
            <Link
              href="/contact"
              className="text-accent underline-offset-4 hover:underline"
            >
              Write to us
            </Link>
            .
          </p>
        }
        meta={
          <>
            <span>Field notes</span>
            <span aria-hidden="true">/</span>
            <span>{String(FAQS.length).padStart(2, "0")} questions</span>
          </>
        }
      >
        <FaqAccordion
          defaultOpenId={FAQS[0]?.id}
          items={FAQS.map((item) => ({
            id: item.id,
            question: item.question,
            body: item.body,
          }))}
        />

        <section
          aria-label="Open your journal"
          className="border-border mt-12 flex flex-col items-start gap-4 border-t pt-8 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-muted-foreground text-body m-0 font-sans">
            Ready when you are — your first page is free.
          </p>
          <Button
            asChild
            className="bg-accent text-accent-foreground hover:bg-accent/90 h-11 px-5"
          >
            <a href={ctaHref}>Open your journal</a>
          </Button>
        </section>
      </ReadingPage>
      <SiteFooter ctaHref={ctaHref} />
    </div>
  );
}
