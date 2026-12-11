"use client";

import * as React from "react";
import { cn } from "@withink/utils";
import { ChevronDown } from "lucide-react";

/**
 * Shared instrument primitives for the settings surfaces. Everything reads
 * from Meridian tokens: hairline rules, a meridian margin with tick marks,
 * Literata headings, Schibsted controls, mono readouts. Nothing here renders
 * a nested plate — groups sit on the page, rows sit on hairlines.
 */

const TICKS = [0, 1, 2, 3, 4] as const;

/** The meridian itself: a dashed hairline with tick marks along the margin. */
export function MeridianRule({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("relative w-px shrink-0", className)}>
      <span className="bg-meridian absolute inset-y-0 left-0 w-px [mask-image:repeating-linear-gradient(to_bottom,black_0_6px,transparent_6px_10px)]" />
      <span className="absolute inset-x-0 top-0 bottom-0 flex flex-col justify-between">
        {TICKS.map((tick) => (
          <React.Fragment key={tick}>
            <span
              className={cn(
                "bg-tick/70 h-px",
                tick % 2 === 0 ? "-ml-1.5 w-3" : "-ml-[3px] w-1.5",
              )}
            />
            {tick < TICKS.length - 1 && <span className="flex-1" />}
          </React.Fragment>
        ))}
      </span>
    </div>
  );
}

export interface SettingNoteProps {
  children: React.ReactNode;
  tone?: "default" | "accent" | "danger";
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

/** A quiet sentence that explains a state — never a card. */
export function SettingNote({
  children,
  tone = "default",
  icon: Icon,
}: SettingNoteProps) {
  return (
    <p
      className={cn(
        "text-caption flex items-start gap-2",
        tone === "danger"
          ? "text-destructive"
          : tone === "accent"
            ? "text-foreground"
            : "text-muted-foreground",
      )}
    >
      {Icon && <Icon aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
      <span className="max-w-[68ch]">{children}</span>
    </p>
  );
}

interface ToggleProps {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  /** Accessible name. When the toggle sits inside a row, the row label also names it. */
  label: string;
  disabled?: boolean;
  id?: string;
}

/**
 * The one switch in settings. A 44px-tall hit area wrapping a 40×22 track;
 * `bg-secondary` at rest, star gold when on, knob in `bg-card` so it reads as
 * a real control in both skies. The colour transition is already neutralised
 * globally under reduced motion.
 */
export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled,
  id,
}: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "group focus-visible:ring-offset-background inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:ring-ring focus-visible:outline-none",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative h-[22px] w-10 rounded-full border transition-colors duration-200",
          checked
            ? "bg-accent border-accent"
            : "bg-secondary border-border group-hover:border-tick",
        )}
      >
        <span
          className={cn(
            "bg-card absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border shadow-sm transition-[left] duration-200",
            checked
              ? "border-accent-foreground/30 left-[calc(100%-1.125rem)]"
              : "border-border left-[3px]",
          )}
        />
      </span>
    </button>
  );
}

interface SwitchRowProps {
  label: string;
  description?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  /** Rendered under the switch, e.g. a time picker revealed when on. */
  children?: React.ReactNode;
}

/**
 * A labelled switch on a row. The label and description are clickable and
 * name the switch; the visual switch is the only interactive affordance (no
 * nested interactive controls).
 */
export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
  id,
  children,
}: SwitchRowProps) {
  const labelId = React.useId();
  return (
    <div className="border-border/60 border-b py-4 last:border-b-0">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 space-y-1">
          <label htmlFor={id} id={labelId} className="block cursor-pointer">
            <span className="text-body-small text-foreground block font-medium">
              {label}
            </span>
            {description && (
              <span className="text-caption mt-0.5 block max-w-[60ch]">
                {description}
              </span>
            )}
          </label>
        </div>
        <Switch
          id={id}
          label={label}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
        />
      </div>
      {children}
    </div>
  );
}

const TONE_ICON: Record<SettingSectionTone, string> = {
  default: "text-muted-foreground",
  danger: "text-destructive",
};

export type SettingSectionTone = "default" | "danger";

interface SettingSectionProps {
  /** Stable anchor id used by the section index and deep links. */
  id?: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  /** A mono value set flush right of the title (e.g. plan, state). */
  readout?: string;
  tone?: SettingSectionTone;
  children: React.ReactNode;
  /** Extra content in the section head, e.g. a state badge. */
  action?: React.ReactNode;
  /** Controlled disclosure state (phones). Omit to keep local state. */
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
}

/**
 * A settings section: an instrument header on a hairline, then a body set
 * against a meridian margin. On phones the header is a disclosure so the page
 * stays scannable; at lg+ it is a static heading with the body always shown —
 * one body render, CSS-only switching, so SSR paints correctly on both.
 */
export function SettingSection({
  id,
  icon: Icon,
  title,
  description,
  readout,
  tone = "default",
  children,
  action,
  open: controlledOpen,
  onOpenChange,
}: SettingSectionProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) =>
    onOpenChange ? onOpenChange(next) : setInternalOpen(next);
  const bodyId = React.useId();
  const titleId = React.useId();

  const head = (
    <>
      <span
        className={cn(
          "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
          tone === "danger"
            ? "border-destructive/30 bg-destructive/[0.06] text-destructive"
            : "border-border bg-card text-foreground",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1 space-y-1">
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span
            id={titleId}
            className={cn(
              "text-h3",
              tone === "danger" ? "text-destructive" : "text-foreground",
            )}
          >
            {title}
          </span>
          {readout && (
            <span
              className={cn("text-readout", TONE_ICON[tone])}
              aria-hidden="true"
            >
              {readout}
            </span>
          )}
          {action}
        </span>
        <span className="text-body-small text-muted-foreground block max-w-[68ch]">
          {description}
        </span>
      </span>
    </>
  );

  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="focus-visible:ring-ring focus-visible:ring-offset-background scroll-mt-28 rounded-sm py-8 first:pt-0 focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none lg:scroll-mt-10"
    >
      <div className="border-border border-t" aria-hidden="true" />
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex w-full cursor-pointer items-start gap-3 pt-6 text-left lg:hidden"
      >
        {head}
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "text-tick mt-1.5 h-4 w-4 shrink-0 transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </button>
      <div className="hidden items-start gap-3 pt-6 lg:flex">{head}</div>

      <div
        id={bodyId}
        className={cn(
          "mt-5 flex gap-4 sm:gap-6 lg:flex lg:pl-11",
          open ? "animate-disclosure flex" : "hidden",
        )}
      >
        <MeridianRule className="hidden lg:block" />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </section>
  );
}

interface SubsectionProps {
  /** Stable anchor id for contextual deep links (e.g. the export block). */
  id?: string;
  title: string;
  description?: string;
  /** Optional trailing action in the sub-head (button, badge). */
  action?: React.ReactNode;
  children: React.ReactNode;
}

/** A titled band inside a section body, separated by a hairline. */
export function Subsection({
  id,
  title,
  description,
  action,
  children,
}: SubsectionProps) {
  const titleId = React.useId();
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-labelledby={titleId}
      className="border-border/60 focus-visible:ring-ring focus-visible:ring-offset-background scroll-mt-28 rounded-sm border-b pb-7 last:mb-0 last:border-b-0 last:pb-0 focus-visible:ring-2 focus-visible:ring-offset-4 focus-visible:outline-none lg:scroll-mt-10 [&:not(:first-child)]:pt-7"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 space-y-1">
          <h3 id={titleId} className="text-title text-foreground">
            {title}
          </h3>
          {description && (
            <p className="text-caption max-w-[62ch]">{description}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * A key/value line — label left, value set in mono (tabular) right. Purely
 * presentational; `status` adds polite live announcements.
 */
export function ReadoutRow({
  label,
  value,
  status = false,
}: {
  label: string;
  value: React.ReactNode;
  status?: boolean;
}) {
  return (
    <div className="border-border/60 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b py-2.5 last:border-b-0">
      <dt className="text-caption">{label}</dt>
      <dd
        className="text-readout text-foreground"
        // `aria-live` is global, but `role="status"` is not allowed on <dd>.
        {...(status ? { "aria-live": "polite" as const } : {})}
      >
        {value}
      </dd>
    </div>
  );
}

/** A quiet inline state chip: a 6px dot and a sans label. */
export function StateChip({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "accent" | "danger";
}) {
  return (
    <span
      className={cn(
        "text-caption inline-flex items-center gap-1.5 font-medium",
        tone === "accent"
          ? "text-foreground"
          : tone === "danger"
            ? "text-destructive"
            : "text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          tone === "accent"
            ? "bg-accent"
            : tone === "danger"
              ? "bg-destructive"
              : "bg-tick",
        )}
      />
      {label}
    </span>
  );
}
