import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";

import { Button } from "@withink/ui/button";

import { appUrl, registerUrl } from "@/config/env";
import { ReadingPage } from "@/components/reading-shell";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "Free forever, with automatic encrypted cloud backup. Upgrade for longer memory, more photo storage, and encrypted sync across more devices.",
  alternates: {
    canonical: "/pricing",
  },
};

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/**
 * Launch prices, recorded in internal-docs/MONETIZATION_PLAN.md §2.
 *
 * The entitlement matrix these rows mirror is `ENTITLEMENTS` in
 * packages/core/src/plans.ts (re-exported by the app as
 * apps/app/src/features/billing/config/plans.ts). The marketing site does not
 * depend on the core package, so keep this table in step with that file when
 * the matrix changes. `duskSky` is a marketing-only derivation: Dusk is part
 * of the Pro appearance extras in the core matrix.
 */
interface Quota {
  backfillDays: number; // Infinity = unlimited
  mediaStorageBytes: number;
  maxConcurrentSessions: number; // Infinity = unlimited
  notebookLimit: number;
  futureLetterLimit: number; // Infinity = unlimited
  curatedThemes: boolean;
  /** Dusk is the Pro-only sky; the other curated skies open at Plus. */
  duskSky: boolean;
  proAppearance: boolean;
}

interface PlanDefinition {
  id: "free" | "plus" | "pro";
  name: string;
  price: string;
  period: string;
  annual: string | null;
  tagline: string;
  cta: string;
  quota: Quota;
}

const PLANS: PlanDefinition[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    period: "forever",
    annual: null,
    tagline: "Everything you need to keep a private diary.",
    cta: "Start writing",
    quota: {
      backfillDays: 14,
      mediaStorageBytes: 100 * MB,
      maxConcurrentSessions: 1,
      notebookLimit: 1,
      futureLetterLimit: 0,
      curatedThemes: false,
      duskSky: false,
      proAppearance: false,
    },
  },
  {
    id: "plus",
    name: "Plus",
    price: "$4.99",
    period: "per month",
    annual: "$39 per year",
    tagline: "A longer memory and room to grow.",
    cta: "Choose Plus",
    quota: {
      backfillDays: 90,
      mediaStorageBytes: 10 * GB,
      maxConcurrentSessions: 3,
      notebookLimit: 3,
      futureLetterLimit: 3,
      curatedThemes: true,
      duskSky: false,
      proAppearance: false,
    },
  },
  {
    id: "pro",
    name: "Pro",
    price: "$9.99",
    period: "per month",
    annual: "$79 per year",
    tagline: "No limits on anything.",
    cta: "Choose Pro",
    quota: {
      backfillDays: Infinity,
      mediaStorageBytes: 50 * GB,
      maxConcurrentSessions: Infinity,
      notebookLimit: 10,
      futureLetterLimit: Infinity,
      curatedThemes: true,
      duskSky: true,
      proAppearance: true,
    },
  },
];

const formatCount = (n: number, singular: string, plural: string) =>
  n === Infinity ? "Unlimited" : `${n} ${n === 1 ? singular : plural}`;

const formatBackfill = (days: number) =>
  days === Infinity ? "Unlimited" : `${days} days`;

const formatStorage = (bytes: number) =>
  bytes >= GB ? `${bytes / GB} GB` : `${bytes / MB} MB`;

const formatLetters = (n: number) =>
  n === 0 ? "None" : formatCount(n, "letter", "letters");

const QUOTA_ROWS: { label: string; render: (quota: Quota) => string }[] = [
  {
    label: "Encrypted cloud backup",
    render: () => "Included",
  },
  {
    label: "Backfill missed days",
    render: (q) => formatBackfill(q.backfillDays),
  },
  {
    label: "Signed-in devices",
    render: (q) => formatCount(q.maxConcurrentSessions, "device", "devices"),
  },
  { label: "Photo storage", render: (q) => formatStorage(q.mediaStorageBytes) },
  {
    label: "Notebooks",
    render: (q) => formatCount(q.notebookLimit, "notebook", "notebooks"),
  },
  {
    label: "Letters to your future self",
    render: (q) => formatLetters(q.futureLetterLimit),
  },
  {
    label: "Aurora, Ember & Lunar skies",
    render: (q) => (q.curatedThemes ? "Included" : "Standard only"),
  },
  {
    label: "Dusk sky",
    render: (q) => (q.duskSky ? "Included" : "—"),
  },
  {
    label: "Curated fonts & accents",
    render: (q) => (q.proAppearance ? "Included" : "—"),
  },
];

export default function PricingPage() {
  const APP_URL = appUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader ctaHref={registerUrl()} />
      <ReadingPage
        title="Writing is free, always."
        intro={
          <p>
            Every plan includes automatic encrypted cloud backup. Upgrades only
            add memory, space, and convenience. Nothing you created ever gets
            locked away.
          </p>
        }
        meta={
          <>
            <span>Plans</span>
            <span aria-hidden="true">/</span>
            <span>USD · billed by our merchant of record</span>
          </>
        }
        className="max-w-6xl"
        backLink={false}
      >
        <div className="mt-8 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-border bg-border font-sans sm:grid-cols-2 lg:grid-cols-3">
          {PLANS.map((plan, index) => (
            <section
              key={plan.id}
              aria-labelledby={`plan-${plan.id}`}
              className="bg-card relative flex flex-col p-6 md:p-7"
            >
              {index === 1 ? (
                <span
                  aria-hidden="true"
                  className="bg-accent absolute inset-x-0 top-0 h-0.5"
                />
              ) : null}
              <div className="flex items-center justify-between gap-3">
                <h2
                  id={`plan-${plan.id}`}
                  className="text-title text-foreground"
                >
                  {plan.name}
                </h2>
                <span
                  aria-hidden="true"
                  className="text-readout text-muted-foreground"
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
              </div>

              <div className="border-border mt-5 border-b pb-5">
                <p className="m-0 flex items-baseline gap-2">
                  <span className="text-foreground font-serif text-[2.5rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                    {plan.price}
                  </span>
                  <span className="text-muted-foreground text-body-small">
                    {plan.period}
                  </span>
                </p>
              </div>
              <p className="text-muted-foreground text-body-small mt-3 min-h-15">
                {plan.annual ? (
                  <>
                    <span className="text-foreground font-medium">
                      {plan.annual}
                    </span>
                    {" "}or month to month.
                  </>
                ) : (
                  <>No card required.</>
                )}
              </p>
              <p className="text-muted-foreground text-body-small mt-1">
                {plan.tagline}
              </p>

              <ul className="divide-border mt-5 flex flex-col divide-y">
                {QUOTA_ROWS.map((row) => {
                  const value = row.render(plan.quota);
                  const off = value === "None" || value === "—";
                  return (
                    <li
                      key={row.label}
                      className="text-body-small flex items-center justify-between gap-4 py-2.5"
                    >
                      <span className="text-muted-foreground">{row.label}</span>
                      {off ? (
                        <span className="text-muted-foreground flex items-center gap-1.5 text-right font-medium">
                          <Minus aria-hidden="true" className="h-3.5 w-3.5" />
                          <span className="sr-only">Not included</span>
                        </span>
                      ) : (
                        <span className="text-foreground flex items-center justify-end gap-1.5 text-right font-medium tabular-nums">
                          <Check
                            aria-hidden="true"
                            className="text-accent h-3.5 w-3.5 shrink-0"
                          />
                          {value}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>

              <div className="mt-auto pt-6">
                <Button
                  variant={plan.id === "plus" ? "default" : "outline"}
                  asChild
                  className="h-11 w-full"
                >
                  <a
                    href={plan.id === "free" ? registerUrl() : `${APP_URL}/login`}
                  >
                    {plan.cta}
                  </a>
                </Button>
              </div>
            </section>
          ))}
        </div>

        <div className="border-border bg-card mt-8 grid gap-6 rounded-lg border p-6 font-sans sm:grid-cols-2 md:p-8">
          <div className="space-y-2">
            <h2 className="text-title text-foreground">
              Free forever: the essentials
            </h2>
            <p className="text-muted-foreground text-body-small">
              Unlimited entries and words, reading and editing, zero-knowledge
              encryption, offline writing, search, and basic
              export. Every plan includes automatic encrypted cloud backup;
              paid plans add a longer backfill, more photo storage, encrypted
              sync across more devices, more notebooks, and letters to your
              future self.
            </p>
          </div>
          <div className="space-y-2">
            <h2 className="text-title text-foreground">
              Downgrade without loss
            </h2>
            <p className="text-muted-foreground text-body-small">
              Downgrading never locks anything you already made; only new
              actions follow the new plan&apos;s limits. Questions about a
              plan?{" "}
              <Link
                href="/contact"
                className="text-accent underline-offset-4 hover:underline"
              >
                Write to us
              </Link>
              .
            </p>
          </div>
          <p className="text-muted-foreground border-border border-t pt-4 text-caption sm:col-span-2">
            Payments are processed by our merchant of record; card details never
            touch withink servers. Reminders, PDF layouts, and voice notes ship
            as they become available on their tiers.
          </p>
        </div>
      </ReadingPage>
      <SiteFooter ctaHref={registerUrl()} />
    </div>
  );
}
