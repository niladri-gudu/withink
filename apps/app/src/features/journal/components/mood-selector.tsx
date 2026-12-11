"use client";

import * as React from "react";
import { IconButton } from "@withink/ui/icon-button";
import { cn } from "@withink/utils";
import { Cloud, CloudRain, CloudSun, Sparkles, Sun, X } from "lucide-react";
import { motion } from "motion/react";

import { MOOD_LABELS } from "@/lib/moods";
import { motionMicro } from "@/lib/motion";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";

// Value is the stored integer (unchanged); only the labels/icons are gentle.
const moods = [
  {
    value: 1,
    label: MOOD_LABELS[0],
    icon: CloudRain,
    activeClass: "text-mood-1 bg-mood-1-bg border-mood-1-border",
    hoverClass: "hover:text-mood-1 hover:bg-mood-1-bg/50",
  },
  {
    value: 2,
    label: MOOD_LABELS[1],
    icon: Cloud,
    activeClass: "text-mood-2 bg-mood-2-bg border-mood-2-border",
    hoverClass: "hover:text-mood-2 hover:bg-mood-2-bg/50",
  },
  {
    value: 3,
    label: MOOD_LABELS[2],
    icon: CloudSun,
    activeClass: "text-mood-3 bg-mood-3-bg border-mood-3-border",
    hoverClass: "hover:text-mood-3 hover:bg-mood-3-bg/50",
  },
  {
    value: 4,
    label: MOOD_LABELS[3],
    icon: Sun,
    activeClass: "text-mood-4 bg-mood-4-bg border-mood-4-border",
    hoverClass: "hover:text-mood-4 hover:bg-mood-4-bg/50",
  },
  {
    value: 5,
    label: MOOD_LABELS[4],
    icon: Sparkles,
    activeClass: "text-mood-5 bg-mood-5-bg border-mood-5-border",
    hoverClass: "hover:text-mood-5 hover:bg-mood-5-bg/50",
  },
];

export function MoodSelector({
  selected,
  onSelect,
  disabled = false,
}: {
  selected: number | null;
  onSelect: (v: number | null) => void;
  /** Reading mode: the mood is shown but cannot be changed. */
  disabled?: boolean;
}) {
  const reduceMotion = useAppReducedMotion();
  const [announcement, setAnnouncement] = React.useState("");
  const buttonsRef = React.useRef<Array<HTMLButtonElement | null>>([]);
  const focusedIndexRef = React.useRef(
    Math.max(
      0,
      moods.findIndex((m) => m.value === selected),
    ),
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const current = focusedIndexRef.current;
    let next = current;

    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = (current + 1) % moods.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = (current - 1 + moods.length) % moods.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = moods.length - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    focusedIndexRef.current = next;
    onSelect(moods[next]!.value);
    buttonsRef.current[next]?.focus();
  };

  const handleClear = () => {
    if (disabled) return;
    onSelect(null);
    // Re-set the live region on a tick so a second clear is announced too.
    setAnnouncement("");
    setTimeout(() => setAnnouncement("Mood cleared"), 0);
  };

  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      <span className="text-readout text-muted-foreground mr-2 hidden sm:inline">
        Mood
      </span>
      <div
        role="radiogroup"
        aria-label="Select mood"
        aria-disabled={disabled || undefined}
        onKeyDown={handleKeyDown}
        className="flex items-center gap-0.5"
      >
        {moods.map((m, index) => (
          <motion.button
            key={m.value}
            ref={(el) => {
              buttonsRef.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected === m.value}
            aria-label={m.label}
            disabled={disabled}
            // Roving tabindex: one stop for the whole group; arrows move
            // between options (required for role="radiogroup").
            tabIndex={
              disabled
                ? -1
                : selected === m.value || (selected === null && index === 0)
                  ? 0
                  : -1
            }
            onClick={() => onSelect(m.value)}
            onFocus={() => {
              focusedIndexRef.current = index;
            }}
            title={m.label}
            whileHover={reduceMotion ? undefined : { scale: 1.05 }}
            whileTap={reduceMotion ? undefined : { scale: 0.94 }}
            transition={reduceMotion ? { duration: 0 } : motionMicro}
            className={cn(
              "focus-visible:ring-ring relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-md border border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
              selected === m.value
                ? m.activeClass
                : cn(
                    selected === null
                      ? "text-muted-foreground/70"
                      : "text-muted-foreground/30",
                    m.hoverClass,
                  ),
            )}
          >
            <m.icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
          </motion.button>
        ))}
      </div>

      {/* Clearing lives outside the radiogroup: a "clear" is not one of the
          five options, so it must not masquerade as a sixth radio. */}
      {selected !== null ? (
        <IconButton
          type="button"
          variant="ghost"
          aria-label="Clear mood"
          title="Clear mood"
          disabled={disabled}
          onClick={handleClear}
          className="text-muted-foreground hover:text-foreground -ml-0.5"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </IconButton>
      ) : null}

      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
