import { cn } from "@withink/utils";

interface WordmarkProps {
  className?: string;
  /** The accent full stop's tint. Defaults to the star-gold accent. */
  dotClassName?: string;
}

/** The house mark: Literata lockup with the accent full stop. */
export function Wordmark({ className, dotClassName }: WordmarkProps) {
  return (
    <span
      className={cn(
        "text-foreground font-serif font-semibold tracking-[-0.03em]",
        className,
      )}
    >
      withink
      <span className={cn("text-accent", dotClassName)}>.</span>
    </span>
  );
}
