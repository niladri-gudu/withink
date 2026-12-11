"use client";

import * as React from "react";
import { cn } from "@withink/utils";

import { SETTINGS_SECTIONS } from "../lib/settings-sections";

interface SettingsSectionIndexProps {
  /** Opens (and scrolls/focuses) the chosen section. */
  onSelect: (id: string) => void;
}

/**
 * The Settings table of contents: chips on phones, a sticky side index on
 * desktop. One landmark, one list of anchors; CSS decides which presentation
 * is visible so the page never renders two competing navigations.
 */
export function SettingsSectionIndex({ onSelect }: SettingsSectionIndexProps) {
  const [activeId, setActiveId] = React.useState<string>(
    SETTINGS_SECTIONS[0]?.id ?? "profile",
  );

  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const first = visible[0]?.target.id;
        if (first) setActiveId(first);
      },
      { rootMargin: "-120px 0px -60% 0px" },
    );

    const elements = SETTINGS_SECTIONS.map((section) =>
      document.getElementById(section.id),
    ).filter((element): element is HTMLElement => element !== null);
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  const select = (id: string) => {
    onSelect(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav aria-label="Settings sections">
      {/* Phones: a sticky chip rail under the masthead. */}
      <div className="border-border bg-background/95 sticky top-14 z-10 -mx-5 mb-2 border-b px-5 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
        <ul className="no-scrollbar flex gap-2 overflow-x-auto">
          {SETTINGS_SECTIONS.map((section) => {
            const active = activeId === section.id;
            return (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  onClick={(event) => {
                    event.preventDefault();
                    select(section.id);
                  }}
                  aria-current={active ? "location" : undefined}
                  className={cn(
                    "text-caption focus-visible:ring-ring inline-flex h-9 shrink-0 items-center rounded-full border px-3 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
                    active
                      ? "border-accent bg-accent-soft text-foreground"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  {section.title}
                </a>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Desktop: a quiet ruled index pinned beside the sections. */}
      <ul className="hidden lg:sticky lg:top-10 lg:block lg:self-start">
        {SETTINGS_SECTIONS.map((section) => {
          const active = activeId === section.id;
          return (
            <li key={section.id}>
              <a
                href={`#${section.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  select(section.id);
                }}
                aria-current={active ? "location" : undefined}
                className={cn(
                  "text-body-small focus-visible:ring-ring relative flex min-h-9 items-center rounded-md px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none",
                  active
                    ? "bg-secondary text-foreground"
                    : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "bg-accent absolute top-1/2 left-0 h-4 w-0.5 -translate-y-1/2 rounded-full transition-opacity",
                    active ? "opacity-100" : "opacity-0",
                  )}
                />
                {section.title}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
