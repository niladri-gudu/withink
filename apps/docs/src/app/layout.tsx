import type { Metadata, Viewport } from "next";
import {
  Literata,
  Schibsted_Grotesk,
  Spline_Sans_Mono,
} from "next/font/google";

import { cn } from "@withink/utils";

import { siteUrl } from "@/config/env";
import { AppProviders } from "@/providers/app-providers";

import "./globals.css";

const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

const schibsted = Schibsted_Grotesk({
  variable: "--font-schibsted",
  subsets: ["latin"],
});

const spline = Spline_Sans_Mono({
  variable: "--font-spline",
  subsets: ["latin"],
  preload: false,
});

/* Resolved per build so previews and local dev do not advertise the
   production URL in Open Graph tags. */
const siteOrigin = siteUrl();

export const metadata: Metadata = {
  title: {
    default: "withink. — your private journal",
    template: "%s | withink.",
  },
  description:
    "A private, encrypted journal. One entry a day, saved on this device and exported anytime as plain text - no trackers, no noise.",
  keywords: [
    "journal",
    "encrypted journal",
    "private writing",
    "daily reflection",
    "digital journal",
    "memory keeping",
    "plain-text export",
    "calm writing",
  ],
  authors: [{ name: "withink. team", url: "https://withink.me" }],
  creator: "withink.",
  publisher: "withink.",
  applicationName: "withink.",
  metadataBase: new URL(siteOrigin),
  icons: {
    icon: [
      { rel: "icon", url: "/favicon.svg", sizes: "any", type: "image/svg+xml" },
      {
        rel: "icon",
        url: "/favicon-16x16.png",
        sizes: "16x16",
        type: "image/png",
      },
      {
        rel: "icon",
        url: "/favicon-32x32.png",
        sizes: "32x32",
        type: "image/png",
      },
    ],
    apple: [
      {
        rel: "apple-touch-icon",
        url: "/apple-touch-icon.png",
        sizes: "180x180",
      },
    ],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    title: "withink. — your private journal",
    description:
      "A private, encrypted journal. One entry a day, saved on this device and exported anytime as plain text - no trackers, no noise.",
    url: siteOrigin,
    siteName: "withink.",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "withink. — your private journal",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "withink. — your private journal",
    description:
      "A private, encrypted journal. One entry a day, saved on this device and exported anytime as plain text - no trackers, no noise.",
    creator: "@withinkme",
    images: ["/og-image.png"],
  },
};

/* Safe-area-aware viewport (notch devices) + browser chrome matching the
   Meridian tokens: porcelain oklch(0.972 0.006 250) / midnight oklch(0.155 0.028 268). */
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1120" },
  ],
};

interface RootLayoutProps {
  children: React.ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      className={cn(
        literata.variable,
        schibsted.variable,
        spline.variable,
        "h-full",
      )}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var match = document.cookie.match(/(^|;)\\s*theme\\s*=\\s*([^;]+)/);
                  var theme = match ? match[2] : null;
                  if (theme) {
                    localStorage.setItem('theme', theme);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="bg-background text-foreground selection:bg-accent selection:text-accent-foreground h-full antialiased">
        <a
          href="#content"
          className="bg-card text-foreground border-border sr-only rounded-lg border px-4 py-2 font-serif text-sm shadow-sm focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          Skip to content
        </a>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
