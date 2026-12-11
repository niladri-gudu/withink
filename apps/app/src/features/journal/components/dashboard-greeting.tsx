"use client";

import * as React from "react";

import { PageHeader } from "@/features/app-shell/components/page-header";

/** Pure mapping so the boundary is easy to reason about (and test). */
export function greetingForHour(hour: number): string {
  if (hour < 12) return "Good morning,";
  if (hour < 18) return "Good afternoon,";
  return "Good evening,";
}

interface DashboardGreetingProps {
  firstName: string;
  /** The viewer's local today (ISO), for the readout's machine date. */
  today: string;
}

/**
 * Time-aware dashboard header, styled as the instrument header: the title
 * leads, a hairline follows, and the date sits below it as readout — never as
 * an eyebrow. The server (and the first client render) paint a neutral
 * "Hello," so the streamed HTML matches hydration exactly; the user's local
 * hour is only read after mount, then the greeting settles.
 */
export function DashboardGreeting({
  firstName,
  today,
}: DashboardGreetingProps) {
  const [greeting, setGreeting] = React.useState("Hello,");

  React.useEffect(() => {
    // Post-mount only: reading the clock during render would hydration-mismatch
    // whenever the server's hour differs from the viewer's.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only time signal, intentionally set after mount
    setGreeting(greetingForHour(new Date().getHours()));
  }, []);

  // The shared instrument header. Only the greeting settles post-mount; the
  // date is derived from the same server-computed local day, so SSR and the
  // first client render agree exactly.
  return (
    <PageHeader
      runningHead="Today"
      title={greeting}
      accent={`${firstName}.`}
      description="Your day, observed. One entry at a time, kept to yourself."
      today={today}
    />
  );
}
