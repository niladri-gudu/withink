import * as React from "react";
import { cn } from "@withink/utils";
import { Check } from "lucide-react";

/**
 * The auth form plate: a flat card on a hairline, with the title leading and a
 * readout line below a rule. Shared by every auth and gate screen.
 */
export function AuthPlate({
  title,
  subtitle,
  readout,
  children,
  footer,
  className,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  readout?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn("bg-card border-border rounded-lg border", className)}
    >
      <div className="px-[var(--surface-pad)] pt-7 pb-6">
        <h1 className="text-h2 text-foreground">{title}</h1>
        {subtitle && (
          <p className="text-body text-muted-foreground mt-2 max-w-[46ch] text-pretty">
            {subtitle}
          </p>
        )}
        {readout && (
          <div className="text-readout text-muted-foreground border-border mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3">
            <span aria-hidden="true" className="bg-accent h-px w-5" />
            {readout}
          </div>
        )}
      </div>
      <div className="space-y-5 px-[var(--surface-pad)] pb-[var(--surface-pad)]">
        {children}
      </div>
      {footer && (
        <div className="border-border px-[var(--surface-pad)] py-4">
          {footer}
        </div>
      )}
    </section>
  );
}

/** A field label paired with its inline error, set right of the label. */
export function FieldLabel({
  htmlFor,
  children,
  error,
  errorId,
}: {
  htmlFor: string;
  children: React.ReactNode;
  error?: string;
  errorId: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <label htmlFor={htmlFor} className="text-label text-muted-foreground">
        {children}
      </label>
      {error && (
        <span
          id={errorId}
          role="alert"
          className="text-caption text-destructive text-right"
        >
          {error}
        </span>
      )}
    </div>
  );
}

/** Input skin shared by the auth forms. Keep `pr-` clear when a toggle sits inside. */
export function fieldInputClass(hasError: boolean, extra?: string) {
  return cn(
    "bg-background h-11 text-[0.9375rem]",
    hasError &&
      "border-destructive/70 focus-visible:border-destructive focus-visible:ring-destructive/30",
    extra,
  );
}

/** A Show / Hide toggle pinned inside a password field. */
export function PasswordToggle({
  shown,
  onToggle,
  labels,
}: {
  shown: boolean;
  onToggle: () => void;
  labels: { show: string; hide: string };
}) {
  const label = shown ? labels.hide : labels.show;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={shown}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring text-caption absolute top-1/2 right-1 flex h-9 -translate-y-1/2 items-center rounded-sm px-2.5 font-medium tracking-[0.08em] uppercase transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      {label}
    </button>
  );
}

/** A quiet acknowledgement row whose checkbox carries the consequence. */
export function AcknowledgeCheckbox({
  id,
  checked,
  onChange,
  disabled,
  children,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        type="checkbox"
        id={id}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="peer sr-only"
      />
      <label
        htmlFor={id}
        className="text-body-small text-muted-foreground hover:text-foreground peer-focus-visible:ring-ring peer-focus-visible:ring-offset-background flex cursor-pointer items-start gap-3 rounded-md leading-relaxed transition-colors select-none peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed"
      >
        <span
          aria-hidden="true"
          className={cn(
            "border-input mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-xs border transition-colors",
            checked && "bg-accent border-accent text-accent-foreground",
          )}
        >
          {checked && <Check className="h-3 w-3" strokeWidth={3} />}
        </span>
        <span>{children}</span>
      </label>
    </div>
  );
}

/** A blocking error band: the problem first, the recovery beneath it. */
export function ErrorBand({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/5 rounded-md border px-4 py-3"
    >
      {children}
    </div>
  );
}

/** A quiet success note: a tick, then the message. */
export function SuccessNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="text-body-small text-muted-foreground flex items-start gap-2.5"
    >
      <Check
        aria-hidden="true"
        className="text-success mt-0.5 h-4 w-4 shrink-0"
        strokeWidth={2.5}
      />
      <span>{children}</span>
    </p>
  );
}

/** A hairline divider carrying a centred label. */
export function OrDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden="true" className="bg-border h-px flex-1" />
      <span className="text-readout text-muted-foreground">{label}</span>
      <span aria-hidden="true" className="bg-border h-px flex-1" />
    </div>
  );
}

/** Shared skin for quiet inline links that act as a secondary action. */
export const quietLinkClass =
  "rounded-sm text-body-small font-medium text-foreground underline decoration-border underline-offset-[5px] transition-colors hover:decoration-accent focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none";
