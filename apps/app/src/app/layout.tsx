import type { Metadata, Viewport } from "next";
import {
  Literata,
  Schibsted_Grotesk,
  Source_Serif_4,
  Spectral,
  Spline_Sans_Mono,
} from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { cn } from "@withink/utils";

import { AppProviders } from "@/providers/app-providers";
import { WebVitals } from "@/components/web-vitals";

import "./globals.css";

/* Meridian's two house voices plus the instrument mono. */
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

/* Selectable journal faces (settings → appearance). Loaded without preload so
   the default reader never pays for a face they have not chosen. */
const spectral = Spectral({
  variable: "--font-spectral",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
  preload: false,
});

const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  style: ["normal", "italic"],
  preload: false,
});

export const metadata: Metadata = {
  title: {
    default: "withink. - Your Digital Diary",
    template: "%s | withink.",
  },
  description:
    "A private, encrypted, and minimal space for your digital thoughts. Built for focus.",
  keywords: [
    "journal",
    "digital diary",
    "encrypted journal",
    "private writing",
    "calm writing",
    "mindfulness journal",
    "minimalist journal",
    "reflection",
  ],
  authors: [{ name: "withink. team", url: "https://withink.me" }],
  creator: "withink.",
  publisher: "withink.",
  applicationName: "withink.",
  metadataBase: new URL(
    process.env.IS_PROD === "true"
      ? "https://app.withink.me"
      : "http://localhost:3000",
  ),
  appleWebApp: {
    capable: true,
    title: "Withink",
    statusBarStyle: "default",
  },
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
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
      "max-video-preview": -1,
      "max-image-preview": "none",
      "max-snippet": -1,
    },
  },
  openGraph: {
    title: "withink. - Your Digital Diary",
    description:
      "A private, encrypted, and minimal space for your digital thoughts. Built for focus.",
    url: "https://withink.me",
    siteName: "withink.",
    locale: "en_US",
    type: "website",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "withink. - Your Digital Diary",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "withink. - Your Digital Diary",
    description:
      "A private, encrypted, and minimal space for your digital thoughts. Built for focus.",
    creator: "@withinkme",
    images: ["/og-image.png"],
  },
};

interface RootLayoutProps {
  children: React.ReactNode;
}

/* viewport-fit=cover lets env(safe-area-inset-*) report the iOS home
   indicator / notch, which the bottom tab bar and its content clearance
   respect. */
export const viewport: Viewport = {
  viewportFit: "cover",
  // Chrome Android: shrink the layout viewport when the keyboard opens so the
  // editor's fixed toolbar and caret scroll stay above it. iOS is handled by
  // the visualViewport listener in EditorToolbarDock.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html
      lang="en"
      className={cn(
        literata.variable,
        schibsted.variable,
        spline.variable,
        spectral.variable,
        sourceSerif.variable,
        "h-full",
      )}
      suppressHydrationWarning
    >
      <head>
        <link rel="manifest" href="/manifest.json" />
        {/* Next's appleWebApp.capable emits the generic `mobile-web-app-capable`
            only; older iOS Safari still checks the Apple-prefixed name. */}
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta
          name="theme-color"
          content="#F6F8FA"
          media="(prefers-color-scheme: light)"
        />
        <meta
          name="theme-color"
          content="#0E1120"
          media="(prefers-color-scheme: dark)"
        />
        {/* Service worker: register in production, self-unregister in dev.
            The branch is resolved at SSR — inline scripts can't reference
            `process` (undefined in the browser; threw a ReferenceError on
            every production load before this was hoisted server-side). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              process.env.NODE_ENV === "production"
                ? `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').catch(function(err) {
                    console.error('Service worker registration failed:', err);
                  });
                });
              }
            `
                : `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.getRegistrations().then(function(regs) {
                    regs.forEach(function(r) { r.unregister(); });
                  });
                  if (window.caches && caches.keys) {
                    caches.keys().then(function(keys) {
                      keys.forEach(function(k) { caches.delete(k); });
                    });
                  }
                });
              }
            `,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var root = document.documentElement;
                  /* Curated appearance (features/settings/appearance/catalog.ts —
                     keep allowlists in sync). Applied pre-paint so a chosen
                     sky, face, or accent never flashes the default. */
                  var palettes = ['midnight', 'aurora', 'ember', 'lunar', 'dusk'];
                  var fonts = ['literata', 'spectral', 'source-serif', 'schibsted', 'spline'];
                  var uiFonts = ['schibsted', 'literata', 'spline'];
                  var accents = ['gold', 'azure', 'sage', 'ember', 'rose', 'violet', 'custom'];
                  /* Account-scoped appearance: the non-secret active account id
                     prefixes each preference key, with the pre-scoping global
                     key as a one-time fallback (migrated by the hook). */
                  var account = null;
                  try {
                    account = localStorage.getItem('withink-active-account');
                  } catch (e) {}
                  function read(key) {
                    if (account) {
                      var scoped = localStorage.getItem(account + '\\u0000' + key);
                      if (scoped !== null) return scoped;
                    }
                    return localStorage.getItem(key);
                  }
                  function apply(key, attr, allowed) {
                    var v = read(key);
                    if (v && allowed.indexOf(v) !== -1) {
                      root.setAttribute(attr, v);
                    }
                  }
                  apply('withink-palette', 'data-palette', palettes);
                  apply('withink-font', 'data-font', fonts);
                  apply('withink-ui-font', 'data-ui-font', uiFonts);
                  apply('withink-accent', 'data-accent', accents);

                  var scale = read('withink-ui-scale') || read('withink-paper-scale');
                  if (scale) root.style.setProperty('--ui-scale', scale);
                  /* Stored sliders are unitless numbers; CSS lengths need a
                     unit. Without this a reload set --reading-width: 52 and
                     --journal-size: 1.1875, both invalid, so the editor
                     silently fell back to the defaults (Batch 5). */
                  var journalSize = read('withink-journal-size');
                  if (journalSize && /^[0-9.]+$/.test(journalSize)) {
                    root.style.setProperty('--journal-size', journalSize + 'rem');
                  }
                  var leading = read('withink-journal-leading');
                  if (leading) root.style.setProperty('--journal-leading', leading);
                  var width = read('withink-reading-width');
                  if (width && /^[0-9.]+$/.test(width)) {
                    root.style.setProperty('--reading-width', width + 'ch');
                  }
                  var hue = read('withink-accent-hue');
                  if (hue) root.style.setProperty('--accent-hue', hue);
                  if (read('withink-density') === 'compact') {
                    root.setAttribute('data-density', 'compact');
                  }
                  if (localStorage.getItem('withink-reduce-motion') === 'true') {
                    root.setAttribute('data-reduce-motion', 'true');
                  }

                  var match = document.cookie.match(/(^|;)\\s*theme\\s*=\\s*([^;]+)/);
                  var theme = match ? match[2] : null;
                  if (theme) {
                    localStorage.setItem('theme', theme);
                  }

                  /* theme-color follows the chosen sky AND the explicit light
                     choice, so a reload with an explicit Night on a light OS
                     does not flash the daylight browser chrome. System mode
                     keeps the media metas so the browser swaps them natively. */
                  var metaColors = {
                    midnight: ['#F6F8FA', '#0E1120'],
                    aurora: ['#F2F7F4', '#0B1A1B'],
                    ember: ['#F8F5F0', '#1A1410'],
                    lunar: ['#F5F6F8', '#16181C'],
                    dusk: ['#F8F3F5', '#1B1219']
                  };
                  var chosenPalette = read('withink-palette');
                  if (!chosenPalette || !metaColors[chosenPalette]) chosenPalette = 'midnight';
                  var storedTheme = localStorage.getItem('theme') || 'light';
                  var prefersDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
                  var effectiveDark = storedTheme === 'dark' || (storedTheme === 'system' && prefersDark);
                  var explicitMode = storedTheme === 'light' || storedTheme === 'dark';
                  var colorPair = metaColors[chosenPalette];
                  var colorMetas = document.querySelectorAll('meta[name="theme-color"]');
                  for (var i = 0; i < colorMetas.length; i++) {
                    var media = colorMetas[i].getAttribute('media') || '';
                    var content = explicitMode
                      ? (effectiveDark ? colorPair[1] : colorPair[0])
                      : (media.indexOf('dark') !== -1 ? colorPair[1] : colorPair[0]);
                    colorMetas[i].setAttribute('content', content);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="bg-background text-foreground selection:bg-accent selection:text-accent-foreground h-full antialiased">
        <WebVitals />
        <SpeedInsights />
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
