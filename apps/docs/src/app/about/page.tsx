import type { Metadata } from "next";

import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { appUrl, registerUrl } from "@/config/env";

export const metadata: Metadata = {
  title: "About",
  description:
    "The mission behind withink.: a private, client-side encrypted daily journal, built for the quiet habit of showing up.",
  alternates: {
    canonical: "/about",
  },
};

const PILLARS = [
  {
    title: "Absolute privacy",
    body: "Entries are encrypted in your browser, before anything leaves your device. Your Diary Password derives the key; the server only ever stores ciphertext and cannot read your pages.",
  },
  {
    title: "Thoughtful design",
    body: "Inspired by our skies — Midnight, Aurora, Ember, Lunar, and Dusk — every element is tuned to soothe the eyes and let the words flow.",
  },
  {
    title: "Gentle reflections",
    body: "Flashbacks resurface slowly and intentionally. There are no social loops — just space to observe your growth.",
  },
];

export default function AboutPage() {
  const ctaHref = registerUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={ctaHref} />
      <ReadingPage
        title="Our story"
        intro={<p>Creating a quiet library in a world full of noise.</p>}
        meta={
          <>
            <span>withink.</span>
            <span aria-hidden="true">/</span>
            <span>About</span>
          </>
        }
      >
        <div className="space-y-6">
          <p>
            At <strong className="text-foreground">withink.</strong>, we
            believe your personal reflections deserve a diary. In an era of
            instant notifications, data harvesting, and scrollable feeds, the
            simple act of taking a pen to paper (or fingers to keys) gets lost
            in the noise.
          </p>
          <p>
            We set out to recreate the peaceful atmosphere of a quiet desk — a
            digital journal built with warmth, intent, and privacy that is
            structural rather than a promise.
          </p>

          <section aria-labelledby="pillars" className="pt-6">
            <h2
              id="pillars"
              className="text-foreground text-h2 border-border mx-0 mt-0 border-t pt-8"
            >
              The three pillars of withink.
            </h2>
            <ol className="mt-2 divide-y divide-border">
              {PILLARS.map((pillar, index) => (
                <li key={pillar.title} className="py-6">
                  <h3 className="text-foreground m-0 font-sans text-title font-normal">
                    <span
                      aria-hidden="true"
                      className="text-readout text-accent mr-3"
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {pillar.title}
                  </h3>
                  <p className="text-muted-foreground mt-2">{pillar.body}</p>
                </li>
              ))}
            </ol>
          </section>

          <p className="border-border border-t pt-6">
            Thank you for choosing to write with us. Welcome to your diary.
          </p>
          <p className="text-muted-foreground font-sans text-body-small">
            Already have an account?{" "}
            <a
              href={appUrl()}
              className="text-accent focus-visible:ring-ring rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Open your journal
            </a>
            .
          </p>
        </div>
      </ReadingPage>
      <SiteFooter ctaHref={ctaHref} />
    </div>
  );
}
