"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { Calendar, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

import { ROUTES } from "@/constants/routes";
import { safeStorage } from "@/lib/safe-storage";
import { formatDisplayDate } from "@/lib/utils/date";

interface YesterdayBannerProps {
  yesterday: string;
  today: string;
  /** The account's all-time entry count; brand-new accounts hide the nudge. */
  hasAnyEntries: boolean;
}

/** Session-scoped dismissal, keyed by the missed date so a different missed
 *  day asks again tomorrow. */
function dismissalKey(yesterday: string) {
  return `withink-yesterday-banner-dismissed:${yesterday}`;
}

/**
 * The quiet "you still have time to write yesterday" note. A hairline plate
 * with a gold mark, dismissible for the session — it informs once, never nags.
 */
export function YesterdayBanner({
  yesterday,
  today,
  hasAnyEntries,
}: YesterdayBannerProps) {
  const [dismissed, setDismissed] = useState(false);
  const reduceMotion = useAppReducedMotion();

  useEffect(() => {
    // Synced after mount so SSR and the first client render agree; reading
    // sessionStorage during render would mismatch hydration.
    if (safeStorage.getSessionItem(dismissalKey(yesterday)) === "true") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDismissed(true);
    }
  }, [yesterday]);

  const dismiss = () => {
    safeStorage.setSessionItem(dismissalKey(yesterday), "true");
    setDismissed(true);
  };

  // A brand-new account has no "yesterday" to return to yet.
  if (!hasAnyEntries) return null;

  return (
    <AnimatePresence>
      {!dismissed && (
        <motion.div
          key="yesterday-banner"
          initial={reduceMotion ? false : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
          className="border-border bg-card flex flex-col justify-between gap-4 rounded-lg border py-3 pr-2 pl-4 sm:flex-row sm:items-center sm:pl-5"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Calendar
              className="text-accent mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2 className="text-title text-foreground">
                Yesterday is still open
              </h2>
              <p className="text-body-small text-muted-foreground">
                {formatDisplayDate(yesterday, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                })}{" "}
                has no entry yet. You can still write it before it closes.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-1 self-stretch sm:self-center">
            <Button
              asChild
              variant="outline"
              className="h-11 w-full cursor-pointer px-4 sm:h-9 sm:w-auto"
            >
              <Link
                href={`${ROUTES.APP.ENTRY(yesterday)}?today=${today}` as Route}
              >
                Write yesterday
              </Link>
            </Button>
            <IconButton
              variant="ghost"
              aria-label="Dismiss this reminder"
              onClick={dismiss}
              className="shrink-0"
            >
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
