"use client";

import * as React from "react";
import { cn } from "@withink/utils";
import { Check, Lock, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  UpgradeDialog,
  type PaywallReason,
} from "@/features/billing/components/upgrade-dialog";
import type { ResolvedPlan } from "@/features/billing/config/plans";

import {
  ACCENTS,
  FONTS,
  isAccentUnlocked,
  isFontUnlocked,
  isPaletteUnlocked,
  isTierUnlocked,
  isUiFontUnlocked,
  PALETTES,
  UI_FONTS,
  type AccentId,
  type FontId,
  type PaletteId,
  type PaletteOption,
  type UiFontId,
} from "./catalog";
import { readableInk } from "./theme-color";
import {
  APPEARANCE_LIMITS,
  useAppearance,
  type AppearancePrefs,
} from "./use-appearance";

const FONT_FAMILY: Record<string, string> = {
  literata: "var(--font-literata)",
  spectral: "var(--font-spectral)",
  "source-serif": "var(--font-source-serif)",
  schibsted: "var(--font-schibsted)",
  spline: "var(--font-spline)",
};

function GroupDivider() {
  return <div aria-hidden="true" className="border-border/60 my-8 border-t" />;
}

function SectionHeading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-4">
      <h3 className="text-title text-foreground">{title}</h3>
      {hint && <p className="text-caption max-w-[26ch] text-right">{hint}</p>}
    </div>
  );
}

function LockChip({ label }: { label?: string }) {
  return (
    <span className="border-border bg-secondary/70 text-muted-foreground flex h-6 min-w-6 shrink-0 items-center justify-center gap-1 rounded-full border px-1.5">
      <Lock className="h-3 w-3" aria-hidden="true" />
      {label && (
        <span className="text-[10px] leading-none font-semibold tracking-wide">
          {label}
        </span>
      )}
    </span>
  );
}

function ActiveMark() {
  return (
    <span className="bg-accent text-accent-foreground ring-background flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2">
      <Check className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  );
}

function SkyPreview({
  palette,
  mode,
  className,
}: {
  palette: PaletteOption;
  mode: "light" | "dark";
  className?: string;
}) {
  const bg = mode === "dark" ? palette.swatchDark : palette.swatchLight;
  // Derive the ink from the sky's own swatch (VIS-12): a future palette can
  // never ship an unreadable preview by reusing a hardcoded foreground.
  const fg = readableInk(bg);
  const accent = mode === "dark" ? palette.accentDark : palette.accentLight;
  return (
    <span
      className={cn(
        "border-border/70 relative flex h-24 w-full flex-col justify-between overflow-hidden rounded-lg border p-3",
        className,
      )}
      style={{ backgroundColor: bg, color: fg }}
      aria-hidden="true"
    >
      <span
        className="font-mono text-[9px] tracking-[0.16em] uppercase"
        style={{ opacity: 0.6 }}
      >
        28 · 11 · {palette.name.slice(0, 3)}
      </span>
      <span className="font-serif text-[13px] leading-snug">
        A quiet day,
        <br />
        kept.
      </span>
      <span
        className="absolute right-3 bottom-3 h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: accent }}
      />
    </span>
  );
}

/**
 * SET-06: state exactly what the writer's plan still withholds, grouped by the
 * tier that opens it. A Plus user can see the single Pro sky, the Pro faces,
 * and the Pro accents without guessing from lock icons.
 */
function PlanUnlocks({ plan }: { plan: ResolvedPlan }) {
  const plusNames = PALETTES.filter(
    (p) => p.minPlan === "plus" && !isPaletteUnlocked(p.id, plan),
  ).map((p) => p.name);
  const proSkyNames = PALETTES.filter(
    (p) => p.minPlan === "pro" && !isPaletteUnlocked(p.id, plan),
  ).map((p) => p.name);
  const faceNames = Array.from(
    new Set(
      [...FONTS, ...UI_FONTS]
        .filter((f) => !isTierUnlocked(f.minPlan, plan))
        .map((f) => f.name),
    ),
  );
  const accentNames = ACCENTS.filter((a) => !isAccentUnlocked(a.id, plan)).map(
    (a) => a.name,
  );

  const proItems = [
    proSkyNames.length > 0 ? `${proSkyNames.join(", ")} sky` : null,
    faceNames.length > 0 ? `${faceNames.length} more faces` : null,
    accentNames.length > 0 ? `${accentNames.length} more accents` : null,
  ].filter((item): item is string => item !== null);

  if (plusNames.length === 0 && proItems.length === 0) return null;

  return (
    <div className="border-border bg-card/50 mt-4 rounded-lg border px-4 py-3">
      <p className="text-caption space-y-0.5">
        {plusNames.length > 0 && (
          <span className="block">
            <span className="text-foreground font-medium">Plus</span> adds{" "}
            {plusNames.join(", ")}.
          </span>
        )}
        {proItems.length > 0 && (
          <span className="block">
            <span className="text-foreground font-medium">Pro</span> adds{" "}
            {proItems.join(", ")}.
          </span>
        )}
      </p>
    </div>
  );
}

function SliderRow({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const id = React.useId();
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4">
        <label
          htmlFor={id}
          className="text-body-small text-foreground font-medium"
        >
          {label}
        </label>
        <span className="text-readout text-muted-foreground">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-accent bg-secondary h-1.5 w-full cursor-pointer appearance-none rounded-full"
      />
    </div>
  );
}

/**
 * Appearance: the sky (palette), the light (mode), the ink (accent), the
 * voices (journal + interface type), and the reading rhythm. Colour and
 * typography are orthogonal: any face can sit on any sky.
 */
export function AppearanceSettings({ plan }: { plan: ResolvedPlan }) {
  const { resolvedTheme, theme, setTheme } = useTheme();
  const prefs = useAppearance();
  const [paywall, setPaywall] = React.useState<PaywallReason | null>(null);
  const [resetOpen, setResetOpen] = React.useState(false);
  // Preview light is derived from the live theme until the writer explicitly
  // flips it; storing only the override avoids a setState-in-effect cascade.
  const [previewOverride, setPreviewOverride] = React.useState<
    "light" | "dark" | null
  >(null);
  const mode = resolvedTheme === "dark" ? "dark" : "light";
  const previewMode = previewOverride ?? mode;

  const sky = (id: PaletteId) => {
    if (!isPaletteUnlocked(id, plan)) {
      setPaywall("themes");
      return;
    }
    prefs.setPrefs({ palette: id });
  };

  const font = (id: FontId) => {
    if (!isFontUnlocked(id, plan)) {
      setPaywall("fonts");
      return;
    }
    prefs.setPrefs({ font: id });
  };

  const uiFont = (id: UiFontId) => {
    if (!isUiFontUnlocked(id, plan)) {
      setPaywall("fonts");
      return;
    }
    prefs.setPrefs({ uiFont: id });
  };

  const accent = (id: AccentId) => {
    if (!isAccentUnlocked(id, plan)) {
      setPaywall("accents");
      return;
    }
    prefs.setPrefs({ accent: id });
  };

  return (
    <>
      {/* ---- Light ------------------------------------------------------ */}
      <SectionHeading
        title="Light"
        hint="Follow the device, or hold one light all day."
      />
      <div className="grid grid-cols-3 gap-3" role="group" aria-label="Light">
        {(
          [
            { id: "system" as const, name: "System", icon: Monitor },
            { id: "light" as const, name: "Daylight", icon: Sun },
            { id: "dark" as const, name: "Night", icon: Moon },
          ] as const
        ).map((m) => {
          const active = theme === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setTheme(m.id)}
              aria-pressed={active}
              className={cn(
                "focus-visible:ring-ring flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-lg border px-3 py-3 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-accent bg-accent-soft text-foreground"
                  : "border-border text-muted-foreground hover:border-accent/50 hover:text-foreground",
              )}
            >
              <m.icon className="h-4 w-4" aria-hidden="true" />
              <span className="text-body-small font-medium">{m.name}</span>
            </button>
          );
        })}
      </div>

      <GroupDivider />

      {/* ---- Skies ------------------------------------------------------ */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-title text-foreground">Sky</h3>
          <p className="text-caption mt-1 max-w-[46ch]">
            The ground and ink of every screen. Preview both lights before you
            choose.
          </p>
        </div>
        <div
          className="border-border flex rounded-full border p-0.5"
          role="group"
          aria-label="Preview light"
        >
          {(["light", "dark"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPreviewOverride(m)}
              aria-pressed={previewMode === m}
              className={cn(
                "focus-visible:ring-ring text-caption rounded-full px-3 py-1 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
                previewMode === m
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "light" ? "Day" : "Night"}
            </button>
          ))}
        </div>
      </div>
      <div
        className="grid grid-cols-2 gap-3 sm:grid-cols-3"
        role="group"
        aria-label="Sky"
      >
        {PALETTES.map((p) => {
          const active = prefs.palette === p.id;
          const unlocked = isPaletteUnlocked(p.id, plan);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => sky(p.id)}
              aria-pressed={active}
              aria-label={
                unlocked
                  ? `${p.name} sky`
                  : `${p.name} sky — requires ${p.minPlan === "plus" ? "Plus" : "Pro"}`
              }
              className={cn(
                "focus-visible:ring-ring group relative rounded-xl border p-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-accent bg-accent-soft"
                  : "border-border hover:border-accent/50",
              )}
            >
              <SkyPreview palette={p} mode={previewMode} />
              <div className="flex items-center gap-2 px-1 pt-2 pb-0.5">
                <div className="min-w-0 flex-1">
                  <span className="text-body-small text-foreground block truncate font-medium">
                    {p.name}
                  </span>
                  <span className="text-caption block truncate">{p.desc}</span>
                </div>
                {unlocked ? (
                  active && <ActiveMark />
                ) : (
                  <LockChip label={p.minPlan === "plus" ? "Plus" : "Pro"} />
                )}
              </div>
            </button>
          );
        })}
      </div>

      <PlanUnlocks plan={plan} />

      <GroupDivider />

      {/* ---- Accent ----------------------------------------------------- */}
      <SectionHeading
        title="Accent"
        hint="One colour for actions, the caret and the active mark."
      />
      <div className="flex flex-wrap items-center gap-3">
        {ACCENTS.map((a) => {
          const active = prefs.accent === a.id;
          const unlocked = isAccentUnlocked(a.id, plan);
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => accent(a.id)}
              aria-pressed={active}
              aria-label={`${a.name}${unlocked ? "" : ` — requires ${a.minPlan === "plus" ? "Plus" : "Pro"}`}`}
              title={unlocked ? a.name : `${a.name} · ${a.minPlan}`}
              className={cn(
                "focus-visible:ring-ring flex h-11 w-11 items-center justify-center rounded-full border-2 transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-foreground"
                  : "hover:border-border border-transparent",
              )}
            >
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full"
                style={{
                  backgroundColor:
                    a.id === "custom"
                      ? `oklch(${mode === "dark" ? "0.835 0.115" : "0.46 0.1"} ${prefs.accentHue})`
                      : mode === "dark"
                        ? a.swatchDark
                        : a.swatchLight,
                }}
              >
                {active && (
                  <Check
                    className="h-4 w-4 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]"
                    aria-hidden="true"
                  />
                )}
                {!unlocked && !active && (
                  <Lock
                    className="h-3.5 w-3.5 text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]"
                    aria-hidden="true"
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>
      {prefs.accent === "custom" && (
        <div className="mt-4 max-w-sm">
          <SliderRow
            label="Hue"
            value={prefs.accentHue}
            display={`${Math.round(prefs.accentHue)}°`}
            min={0}
            max={360}
            step={1}
            onChange={(value) => prefs.setPrefs({ accentHue: value })}
          />
        </div>
      )}

      <GroupDivider />

      {/* ---- Journal type ---------------------------------------------- */}
      <SectionHeading
        title="Journal voice"
        hint="The face your entries are written in."
      />
      <div className="grid gap-2" role="group" aria-label="Journal voice">
        {FONTS.map((f) => {
          const active = prefs.font === f.id;
          const unlocked = isFontUnlocked(f.id, plan);
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => font(f.id)}
              aria-pressed={active}
              aria-label={unlocked ? undefined : `${f.name} — requires Pro`}
              className={cn(
                "focus-visible:ring-ring flex min-h-14 items-center gap-4 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-accent bg-accent-soft"
                  : "border-border hover:border-accent/50",
              )}
            >
              <span
                className="text-foreground min-w-0 flex-1 truncate text-xl"
                style={{ fontFamily: FONT_FAMILY[f.id] }}
              >
                {f.name}
              </span>
              <span className="text-caption hidden max-w-[24ch] text-right sm:block">
                {f.desc}
              </span>
              {unlocked ? active && <ActiveMark /> : <LockChip label="Pro" />}
            </button>
          );
        })}
      </div>

      <GroupDivider />

      {/* ---- Interface type -------------------------------------------- */}
      <SectionHeading
        title="Interface voice"
        hint="The face of controls, labels and navigation."
      />
      <div
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        role="group"
        aria-label="Interface voice"
      >
        {UI_FONTS.map((f) => {
          const active = prefs.uiFont === f.id;
          const unlocked = isUiFontUnlocked(f.id, plan);
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => uiFont(f.id as UiFontId)}
              aria-pressed={active}
              aria-label={unlocked ? undefined : `${f.name} — requires Pro`}
              className={cn(
                "focus-visible:ring-ring flex min-h-14 items-center gap-2 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-accent bg-accent-soft"
                  : "border-border hover:border-accent/50",
              )}
            >
              <span
                className="text-foreground min-w-0 flex-1 truncate text-sm font-medium"
                style={{ fontFamily: FONT_FAMILY[f.id] }}
              >
                {f.name}
              </span>
              {unlocked ? active && <ActiveMark /> : <LockChip label="Pro" />}
            </button>
          );
        })}
      </div>

      <GroupDivider />

      {/* ---- Reading rhythm ------------------------------------------- */}
      <SectionHeading
        title="Reading rhythm"
        hint="Tune the page to your eyes. Changes apply everywhere."
      />
      <div className="space-y-6">
        <SliderRow
          label="Interface size"
          value={prefs.scale}
          display={`${Math.round(prefs.scale * 100)}%`}
          min={APPEARANCE_LIMITS.scale[0]}
          max={APPEARANCE_LIMITS.scale[1]}
          step={0.025}
          onChange={(value) => prefs.setPrefs({ scale: value })}
        />
        <SliderRow
          label="Entry size"
          value={prefs.journalSize}
          display={`${prefs.journalSize.toFixed(2)} rem`}
          min={APPEARANCE_LIMITS.journalSize[0]}
          max={APPEARANCE_LIMITS.journalSize[1]}
          step={0.0625}
          onChange={(value) => prefs.setPrefs({ journalSize: value })}
        />
        <SliderRow
          label="Line height"
          value={prefs.leading}
          display={prefs.leading.toFixed(2)}
          min={APPEARANCE_LIMITS.leading[0]}
          max={APPEARANCE_LIMITS.leading[1]}
          step={0.05}
          onChange={(value) => prefs.setPrefs({ leading: value })}
        />
        <SliderRow
          label="Reading width"
          value={prefs.width}
          display={`${prefs.width} characters`}
          min={APPEARANCE_LIMITS.width[0]}
          max={APPEARANCE_LIMITS.width[1]}
          step={2}
          onChange={(value) => prefs.setPrefs({ width: value })}
        />
      </div>

      <div className="border-border bg-card/60 mt-5 rounded-lg border p-5">
        <p className="text-readout text-muted-foreground mb-3">
          Friday · 28 November
        </p>
        <p className="text-journal text-foreground/90 max-w-[var(--reading-width)]">
          The rain stopped around four. I stood at the window long enough to
          watch the street lights come on one by one, and thought about how
          ordinary days are the ones we miss most.
        </p>
        {/* The accent shown both ways it is used: a fill with its foreground,
            and a readable text/link colour. */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="bg-accent text-accent-foreground text-caption inline-flex items-center rounded-md px-2.5 py-1 font-medium">
            Accent
          </span>
          <span className="text-accent-text text-caption underline underline-offset-4">
            A link in your accent
          </span>
        </div>
      </div>

      <GroupDivider />

      {/* ---- Layout & motion ------------------------------------------ */}
      <SectionHeading title="Layout" />
      <div
        className="grid grid-cols-2 gap-3"
        role="group"
        aria-label="Layout density"
      >
        {(
          [
            {
              id: "comfortable" as const,
              name: "Comfortable",
              desc: "More air",
            },
            { id: "compact" as const, name: "Compact", desc: "More on screen" },
          ] as const
        ).map((d) => {
          const active = prefs.density === d.id;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => prefs.setPrefs({ density: d.id })}
              aria-pressed={active}
              className={cn(
                "focus-visible:ring-ring rounded-lg border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
                active
                  ? "border-accent bg-accent-soft"
                  : "border-border hover:border-accent/50",
              )}
            >
              <span className="text-body-small text-foreground block font-medium">
                {d.name}
              </span>
              <span className="text-caption">{d.desc}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        <button
          type="button"
          role="switch"
          aria-checked={prefs.reduceMotion}
          onClick={() => prefs.setPrefs({ reduceMotion: !prefs.reduceMotion })}
          className="focus-visible:ring-ring border-border hover:border-accent/50 flex w-full items-center justify-between gap-4 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <span>
            <span className="text-body-small text-foreground block font-medium">
              Reduced motion
            </span>
            <span className="text-caption">
              Hold every transition still. Also follows your device setting.
            </span>
          </span>
          <span
            className={cn(
              "relative h-6 w-11 shrink-0 rounded-full transition-colors",
              prefs.reduceMotion
                ? "bg-accent"
                : "bg-secondary border-border border",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 left-0.5 h-5 w-5 rounded-full border shadow-sm transition-transform",
                prefs.reduceMotion
                  ? "border-accent-foreground/30 bg-accent-foreground translate-x-5"
                  : "border-border bg-card",
              )}
            />
          </span>
        </button>
      </div>

      <div className="mt-8">
        <button
          type="button"
          onClick={() => setResetOpen(true)}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring text-body-small inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          Reset appearance settings
        </button>
      </div>

      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Reset appearance?"
        description="This returns your sky, type, accent, interface size, reading width and motion to the defaults for this diary. Your entries are untouched."
        confirmLabel="Reset appearance"
        cancelLabel="Keep my look"
        onConfirm={() => {
          prefs.reset();
          setResetOpen(false);
        }}
      />

      <UpgradeDialog
        open={paywall !== null}
        onOpenChange={(open) => {
          if (!open) setPaywall(null);
        }}
        reason={paywall ?? "themes"}
        plan={plan}
      />
    </>
  );
}

export type { AppearancePrefs };
