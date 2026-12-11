"use client";

import * as React from "react";
import { Plus } from "lucide-react";

import { cn } from "@withink/utils";

export interface FaqAccordionItem {
  id: string;
  question: string;
  body: React.ReactNode;
}

interface FaqAccordionProps {
  items: FaqAccordionItem[];
  /** The first question opens on load. */
  defaultOpenId?: string;
}

/**
 * Keyboard-usable disclosure list. Each question is a native button carrying
 * `aria-expanded` and `aria-controls`; every answer stays in the DOM (removed
 * from the tab order, hidden from AT and pointer input, while closed) so the
 * page's content is complete without JavaScript and mirrors the JSON-LD. The
 * gold leaf rotates to mark the open state.
 */
export function FaqAccordion({ items, defaultOpenId }: FaqAccordionProps) {
  const [openId, setOpenId] = React.useState<string | null>(
    defaultOpenId ?? items[0]?.id ?? null,
  );

  return (
    <ul className="border-border divide-border border-y">
      {items.map((item, index) => {
        const open = openId === item.id;
        const buttonId = `faq-question-${item.id}`;
        const panelId = `faq-answer-${item.id}`;
        return (
          <li key={item.id} className="border-border border-t first:border-t-0">
            <h2 className="m-0">
              <button
                type="button"
                id={buttonId}
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpenId(open ? null : item.id)}
                className="focus-visible:ring-ring group flex w-full cursor-pointer items-start justify-between gap-6 py-5 text-left focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none"
              >
                <span className="flex min-w-0 items-baseline gap-4">
                  <span
                    aria-hidden="true"
                    className="text-readout text-muted-foreground shrink-0 tabular-nums"
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="text-foreground font-serif text-h3">
                    {item.question}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "border-border text-muted-foreground group-hover:text-foreground mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-transform duration-200",
                    open && "border-accent text-accent rotate-45",
                  )}
                >
                  <Plus className="h-4 w-4" />
                </span>
              </button>
            </h2>
            <div
              id={panelId}
              role="region"
              aria-labelledby={buttonId}
              className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div
                inert={!open}
                className={cn(
                  "overflow-hidden motion-reduce:overflow-visible",
                  !open && "invisible motion-reduce:hidden",
                )}
              >
                <div className="text-muted-foreground [&_a]:text-accent [&_a]:underline-offset-4 [&_a:hover]:underline [&_p]:m-0 max-w-[62ch] pb-6 pl-9 font-serif text-[1.0625rem] leading-[1.7]">
                  {item.body}
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
