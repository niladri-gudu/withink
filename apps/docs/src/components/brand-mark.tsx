import { cn } from "@withink/utils";

interface WordmarkProps {
  className?: string;
  /** The enlarged mark shown when the mobile nav drawer is open. */
  size?: "default" | "large";
}

/**
 * The withink. wordmark: Literata at medium weight with the star-gold period
 * as the only colour in the mark. Matches the app shell's sidebar brand.
 */
export function Wordmark({ className, size = "default" }: WordmarkProps) {
  return (
    <span
      className={cn(
        "text-foreground font-serif leading-none font-medium tracking-[-0.04em]",
        size === "large" ? "text-[1.75rem]" : "text-[1.35rem]",
        className,
      )}
    >
      withink<span className="text-accent">.</span>
    </span>
  );
}

interface StarGlyphProps {
  className?: string;
  /** Render a four-point meridian star instead of a dot. */
  star?: boolean;
}

/** A small instrument glyph: the period as a plotted star. */
export function StarGlyph({ className, star = true }: StarGlyphProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={cn("h-3.5 w-3.5", className)}
      fill="none"
    >
      {star ? (
        <path
          d="M8 1.5v13M1.5 8h13M4 4l8 8M12 4l-8 8"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="round"
        />
      ) : (
        <circle cx="8" cy="8" r="2.5" fill="currentColor" />
      )}
    </svg>
  );
}
