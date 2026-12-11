import { cn } from "@withink/utils";

/** The instrument rule under the top row: drawn once the page scrolls. */
export function ScrollRule({ scrolled }: { scrolled: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-accent absolute inset-x-0 -bottom-px h-px origin-left transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
        scrolled ? "scale-x-100" : "scale-x-0",
      )}
    />
  );
}
