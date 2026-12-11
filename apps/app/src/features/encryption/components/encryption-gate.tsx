"use client";

import * as React from "react";

import { SkyPlot } from "@/features/auth/components/sky-plot";
import { Wordmark } from "@/features/auth/components/wordmark";

interface EncryptionGateProps {
  children: React.ReactNode;
  /** Attached to the plate so focus-trapping gates can wrap the dialog. */
  containerRef?: React.Ref<HTMLElement>;
  /** A short readout shown under the wordmark, e.g. "Diary lock / Encrypted". */
  readout?: string;
  /**
   * "spread" (default): the auth layout's split panel with a wordmark rail on
   * desktop, stacked with a compact header on phones. "stacked": the same
   * stacked header on every viewport.
   */
  variant?: "spread" | "stacked";
}

/**
 * Full-screen wrapper for the lock / encryption gate screens, in the auth
 * layout's language: the wordmark, a note and a quiet meridian plot beside a
 * single flat plate. No paper texture; the plot is structure, not decoration.
 *
 * Scrolls vertically instead of clipping when the plate is taller than a
 * short phone screen. No overflow-hidden anywhere.
 */
export function EncryptionGate({
  children,
  containerRef,
  readout = "Private observatory",
  variant = "spread",
}: EncryptionGateProps) {
  if (variant === "stacked") {
    return (
      <div className="bg-background fixed inset-0 z-[9999] overflow-y-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] select-none">
        <div className="flex min-h-full flex-col items-center px-4 pt-10 pb-12 sm:px-6">
          <div className="w-full max-w-md">
            <div className="mb-8 flex items-center justify-between gap-4">
              <span>
                <Wordmark className="text-2xl" />
              </span>
              <span className="text-readout text-muted-foreground">
                {readout}
              </span>
            </div>
            <div
              ref={containerRef as React.Ref<HTMLDivElement>}
              className="bg-card border-border w-full rounded-lg border"
            >
              {children}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-background fixed inset-0 z-[9999] flex overflow-y-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] select-none">
      <aside className="hidden flex-1 flex-col justify-between px-14 py-12 lg:flex xl:px-20">
        <div>
          <span>
            <Wordmark className="text-[1.75rem]" />
          </span>
          <div className="text-readout text-muted-foreground mt-3 flex items-center gap-3">
            <span aria-hidden="true" className="bg-accent h-px w-7" />
            <span>{readout}</span>
          </div>
        </div>

        <div className="max-w-md space-y-10">
          <p className="text-hero text-foreground">
            Your writing stays on your device.{" "}
            <span className="text-muted-foreground font-normal italic">
              Sealed before it leaves.
            </span>
          </p>
          <SkyPlot
            className="meridian-draw w-[min(16rem,70%)]"
            values={[0.36, 0.52, 0.44, 0.64]}
          />
        </div>

        <p className="text-readout text-muted-foreground">End-to-end sealed</p>
      </aside>

      <div className="flex min-h-full flex-1 items-center justify-center px-4 py-10 sm:px-8 lg:max-w-[34rem] lg:px-10">
        <div
          ref={containerRef as React.Ref<HTMLDivElement>}
          className="bg-card border-border w-full max-w-md rounded-lg border lg:max-w-none"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
