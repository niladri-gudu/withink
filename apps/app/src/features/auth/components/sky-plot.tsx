import { cn } from "@withink/utils";

interface SkyPlotProps {
  className?: string;
  /** Coordinates for plotted readings, as roughly-normalised y-values. */
  values: number[];
}

/**
 * A quiet instrument vignette: a circular star plot with meridian arms,
 * degree ticks and a trail of plotted readings. All geometry is fixed —
 * this is a diagram of the instrument, not a chart of anyone's data.
 */
export function SkyPlot({ className, values }: SkyPlotProps) {
  return (
    <svg
      viewBox="0 0 400 400"
      aria-hidden="true"
      className={cn("h-auto w-full overflow-visible", className)}
    >
      {/* Frame and reticle */}
      <circle
        cx="200"
        cy="200"
        r="150"
        className="fill-none stroke-border"
        strokeWidth="1"
      />
      <circle
        cx="200"
        cy="200"
        r="110"
        className="fill-none stroke-border"
        strokeWidth="1"
        strokeDasharray="1 5"
      />
      <line
        x1="200"
        y1="30"
        x2="200"
        y2="370"
        className="stroke-border"
        strokeWidth="1"
      />
      <line
        x1="30"
        y1="200"
        x2="370"
        y2="200"
        className="stroke-border"
        strokeWidth="1"
      />

      {/* Degree ticks, longer every 30° */}
      {Array.from({ length: 72 }, (_, i) => {
        const angle = (i * 5 * Math.PI) / 180;
        const major = i % 6 === 0;
        const inner = major ? 150 : 162;
        return (
          <line
            key={i}
            x1={200 + Math.cos(angle) * inner}
            y1={200 + Math.sin(angle) * inner}
            x2={200 + Math.cos(angle) * 170}
            y2={200 + Math.sin(angle) * 170}
            className={major ? "stroke-tick" : "stroke-meridian"}
            strokeWidth="1"
          />
        );
      })}

      {/* Plotted readings: node on the axis, guide out to the rim */}
      {values.map((value, i) => {
        const y = 20 + Math.max(0, Math.min(1, value)) * 360;
        return (
          <g key={i}>
            <line
              x1="30"
              y1={y}
              x2="330"
              y2={y}
              className="stroke-border"
              strokeWidth="1"
              strokeDasharray="2 6"
              opacity="0.7"
            />
            <circle cx="30" cy={y} r="2.5" className="fill-data" />
            <circle
              cx="330"
              cy={y}
              r="3"
              className="fill-background stroke-accent"
              strokeWidth="1.25"
            />
          </g>
        );
      })}

      {/* The star at the centre of the plot */}
      <circle cx="200" cy="200" r="3.5" className="fill-accent" />
      <circle
        cx="200"
        cy="200"
        r="9"
        className="fill-none stroke-accent/40"
        strokeWidth="1"
      />
    </svg>
  );
}
