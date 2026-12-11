import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

const R2_PUBLIC_HOST = process.env.R2_PUBLIC_URL
  ? new URL(process.env.R2_PUBLIC_URL).hostname
  : "assets.withink.me";

const nextConfig: NextConfig = {
  // React Compiler: automatic memoization, fewer manual re-render guards.
  // It runs Babel over every file, which dominates dev compile time; allow
  // disabling it locally with NEXT_DISABLE_REACT_COMPILER=1.
  reactCompiler: process.env.NEXT_DISABLE_REACT_COMPILER !== "1",

  // Cache Components (PPR): mix static, cached (`use cache`), and dynamic
  // (Suspense) content per route. Foundational — adopted from day one.
  cacheComponents: true,

  typedRoutes: true,

  typescript: {
    // The in-build type checker is a forked worker that OOMs on low-memory
    // machines. Vercel/CI keep it on; a constrained local build can opt out
    // with NEXT_SKIP_BUILD_TYPECHECK=1 and rely on `pnpm typecheck`.
    ignoreBuildErrors: process.env.NEXT_SKIP_BUILD_TYPECHECK === "1",
  },

  // Internal workspace packages ship as source; transpile them at build time.
  transpilePackages: [
    "@withink/contracts",
    "@withink/core",
    "@withink/editor",
    "@withink/theme",
    "@withink/tokens",
    "@withink/ui",
    "@withink/utils",
  ],

  experimental: {
    // Reuse client-side RSC payloads for back/forward and quick tab switches
    // so local-first navigation does not re-render the shell on every hop.
    staleTimes: { dynamic: 30, static: 180 },
    // Minify server bundles: smaller cold-start parse cost on Vercel. Next 16
    // defaults to true; the old explicit `false` only slowed cold starts.
    serverMinification: true,
    // Cap build workers explicitly: the build script's NEXT_WORKER_CONCURRENCY
    // is no longer read by Next 16, and 15 page-data workers (one per core)
    // crash the worker processes under memory pressure. Overridable for
    // low-memory machines (e.g. NEXT_BUILD_CPUS=1).
    cpus: Number(process.env.NEXT_BUILD_CPUS ?? 4),
  },

  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: R2_PUBLIC_HOST },
    ],
  },

  async headers() {
    const isProd = process.env.IS_PROD === "true";
    // The SDK uses the account-level path-style endpoint, so connect exactly
    // there — a wildcard subdomain would allow any bucket host if the account
    // id is ever inferred from the URL.
    const R2_UPLOAD_HOST = process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : "https://*.r2.cloudflarestorage.com";

    const cspHeader = `
      default-src 'self';
      script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"};
      script-src-attr 'none';
      style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
      img-src 'self' blob: data: https://lh3.googleusercontent.com https://${R2_PUBLIC_HOST};
      font-src 'self' data: https://fonts.gstatic.com;
      connect-src 'self' ${isProd ? "" : "ws: wss:"} ${R2_UPLOAD_HOST} https://${R2_PUBLIC_HOST} https://fonts.googleapis.com https://fonts.gstatic.com;
      object-src 'none';
      worker-src 'self' blob:;
      child-src 'self' blob:;
      frame-ancestors 'none';
      form-action 'self' https://accounts.google.com;
      base-uri 'self';
    `
      .replace(/\s{2,}/g, " ")
      .trim();

    const headers = [
      { key: "Content-Security-Policy", value: cspHeader },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-XSS-Protection", value: "1; mode=block" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
    ];

    if (isProd) {
      headers.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains; preload",
      });
    }

    return [
      {
        source: "/:path*",
        headers,
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  // Only needed in CI/Vercel for source-map upload; local builds skip it.
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  // Proxy envelopes through our own origin so ad-blockers don't drop them.
  // Safe with proxy.ts: /monitoring is not a protected route.
  tunnelRoute: "/monitoring",
  webpack: {
    treeshake: { removeDebugLogging: true },
  },
});
