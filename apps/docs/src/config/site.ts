import type { Route } from "next";

// Shared static config for the docs surface: navigation and support inbox.
// Origin-dependent URLs (sitemap, robots, OG) live in env.ts.

/** Support inbox used by the contact and privacy pages. */
export const SUPPORT_EMAIL = "niladrigudu@gmail.com";

/** Social accounts (real, linked from the contact page and footer). */
export const SOCIAL_LINKS = {
  x: "https://twitter.com/withinkme",
  github: "https://github.com/withinkme",
} as const;

interface NavItem {
  href: Route;
  label: string;
}

// Explicitly typed as arrays of NavItem so `next/link`'s typed-routes overload
// resolves against the union instead of a single literal route.
export const PRIMARY_NAV: NavItem[] = [
  { href: "/about", label: "Journal" },
  { href: "/privacy", label: "Privacy" },
  { href: "/pricing", label: "Pricing" },
  { href: "/faq", label: "FAQ" },
];

interface FooterColumn {
  title: string;
  links: NavItem[];
}

/**
 * Footer columns. Every link points at a page or a real section on the
 * landing page; no placeholder destinations.
 */
export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Product",
    links: [
      { href: "/#entry", label: "The entry" },
      { href: "/#flashbacks", label: "Flashbacks" },
      { href: "/#insights", label: "Insights" },
      { href: "/#privacy", label: "Privacy" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Withink",
    links: [
      { href: "/about", label: "About" },
      { href: "/faq", label: "FAQ" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy policy" },
      { href: "/terms", label: "Terms of service" },
    ],
  },
];

export const FOOTER_NAV: NavItem[] = [
  { href: "/about", label: "About" },
  { href: "/pricing", label: "Pricing" },
  { href: "/faq", label: "FAQ" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/contact", label: "Contact" },
];
