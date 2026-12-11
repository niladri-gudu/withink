"use client";

import { useState } from "react";
import { Button } from "@withink/ui/button";
import { IconButton } from "@withink/ui/icon-button";
import { Select } from "@withink/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@withink/ui/sheet";
import { cn } from "@withink/utils";
import { Check, Search, SlidersHorizontal, X } from "lucide-react";

import { MOOD_LABELS } from "@/lib/moods";

export type TimeFilter = "all" | "week" | "month";

const TIME_OPTIONS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "All time" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
];

const MOOD_OPTIONS: { value: string; label: string }[] = [
  { value: "all", label: "All moods" },
  { value: "1", label: MOOD_LABELS[0] },
  { value: "2", label: MOOD_LABELS[1] },
  { value: "3", label: MOOD_LABELS[2] },
  { value: "4", label: MOOD_LABELS[3] },
  { value: "5", label: MOOD_LABELS[4] },
];

interface EntriesControlsProps {
  search: string;
  onSearchChange: (value: string) => void;
  timeFilter: TimeFilter;
  onTimeFilterChange: (value: TimeFilter) => void;
  moodFilter: string;
  onMoodFilterChange: (value: string) => void;
  /** "all" or a notebook id; only offered when the user has >1 notebook. */
  notebookFilter: string;
  onNotebookFilterChange: (value: string) => void;
  notebooks: { id: string; name: string }[];
  /** Id for the search field so other surfaces (the calendar) can focus it. */
  searchInputId?: string;
}

/** A removable active filter, shown as a hairline chip on phones. */
function ActiveChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Remove ${label} filter`}
      className="border-border bg-card text-foreground hover:border-accent/60 focus-visible:ring-ring inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 font-sans text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none sm:h-8 sm:px-3"
    >
      {label}
      <X className="h-3 w-3" aria-hidden="true" />
    </button>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "focus-visible:ring-ring inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-md border px-3.5 font-sans text-sm transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none",
        active
          ? "border-accent bg-accent-soft text-foreground"
          : "border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground",
      )}
    >
      {active && (
        <Check className="text-accent h-3.5 w-3.5" aria-hidden="true" />
      )}
      {children}
    </button>
  );
}

/**
 * Sticky search + filter rail for the timeline. On phones the search pins
 * under the header with a filter trigger that opens a bottom sheet; md+
 * shows the search beside the selects. The rail sits on one hairline so it
 * reads as instrument chrome, not a card.
 */
export function EntriesControls({
  search,
  onSearchChange,
  timeFilter,
  onTimeFilterChange,
  moodFilter,
  onMoodFilterChange,
  notebookFilter,
  onNotebookFilterChange,
  notebooks,
  searchInputId,
}: EntriesControlsProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const showNotebooks = notebooks.length > 1;

  const activeCount =
    (timeFilter !== "all" ? 1 : 0) +
    (moodFilter !== "all" ? 1 : 0) +
    (showNotebooks && notebookFilter !== "all" ? 1 : 0);

  const activeNotebook = notebooks.find((n) => n.id === notebookFilter);
  const timeLabel = TIME_OPTIONS.find((o) => o.value === timeFilter)?.label;
  const activeMoodLabel = MOOD_OPTIONS.find(
    (o) => o.value === moodFilter,
  )?.label;

  return (
    <div className="bg-background/95 border-border sticky -top-px z-20 border-b py-3 backdrop-blur-md">
      {/* Phone: search + filters trigger (filters open the sheet) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="text"
            placeholder="Search title, text, date…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Search entries"
            autoComplete="off"
            enterKeyHint="search"
            className="border-border bg-card placeholder:text-muted-foreground focus-visible:border-accent focus-visible:ring-ring h-11 w-full rounded-md border pr-12 pl-9 text-base transition-[border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:pr-9 md:h-10 md:text-sm"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Clear search"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-1 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:ring-2 focus-visible:outline-none sm:h-8 sm:w-8"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="relative shrink-0 md:hidden">
          <IconButton
            variant="outline"
            aria-label={
              activeCount > 0 ? `Filters, ${activeCount} active` : "Filters"
            }
            onClick={() => setFiltersOpen(true)}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </IconButton>
          {activeCount > 0 && (
            <span
              aria-hidden="true"
              className="bg-accent text-accent-foreground absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 font-mono text-[0.625rem] font-semibold tabular-nums"
            >
              {activeCount}
            </span>
          )}
        </div>

        {/* md+: inline selects, one hairline apart */}
        <div className="hidden shrink-0 items-center gap-2 md:flex">
          <Select
            value={timeFilter}
            onChange={(e) => onTimeFilterChange(e.target.value as TimeFilter)}
            aria-label="Filter by time range"
            className="[&_select]:h-10 [&_select]:text-sm"
          >
            {TIME_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select
            value={moodFilter}
            onChange={(e) => onMoodFilterChange(e.target.value)}
            aria-label="Filter by mood"
            className="[&_select]:h-10 [&_select]:text-sm"
          >
            {MOOD_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
          {showNotebooks && (
            <Select
              value={notebookFilter}
              onChange={(e) => onNotebookFilterChange(e.target.value)}
              aria-label="Filter by notebook"
              className="[&_select]:h-10 [&_select]:text-sm"
            >
              <option value="all">All notebooks</option>
              {notebooks.map((notebook) => (
                <option key={notebook.id} value={notebook.id}>
                  {notebook.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      </div>

      {/* Phone: active-filter chips summary row */}
      {activeCount > 0 && (
        <div className="mt-2 flex items-center gap-2 overflow-x-auto md:hidden">
          {timeFilter !== "all" && timeLabel && (
            <ActiveChip
              label={timeLabel}
              onRemove={() => onTimeFilterChange("all")}
            />
          )}
          {moodFilter !== "all" && activeMoodLabel && (
            <ActiveChip
              label={activeMoodLabel}
              onRemove={() => onMoodFilterChange("all")}
            />
          )}
          {showNotebooks && notebookFilter !== "all" && activeNotebook && (
            <ActiveChip
              label={activeNotebook.name}
              onRemove={() => onNotebookFilterChange("all")}
            />
          )}
        </div>
      )}

      {/* Filter sheet (phones): chip rows for time range, mood, notebook */}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="gap-5">
          <SheetHeader>
            <SheetTitle>Filter entries</SheetTitle>
            <SheetDescription>
              Narrow the timeline by when it was written and how it felt.
            </SheetDescription>
          </SheetHeader>

          <fieldset className="space-y-3">
            <legend className="text-readout text-muted-foreground">
              Time range
            </legend>
            <div className="flex flex-wrap gap-2">
              {TIME_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  active={timeFilter === option.value}
                  onClick={() => onTimeFilterChange(option.value)}
                >
                  {option.label}
                </FilterChip>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-readout text-muted-foreground">Mood</legend>
            <div className="flex flex-wrap gap-2">
              {MOOD_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  active={moodFilter === option.value}
                  onClick={() => onMoodFilterChange(option.value)}
                >
                  {option.label}
                </FilterChip>
              ))}
            </div>
          </fieldset>

          {showNotebooks && (
            <fieldset className="space-y-3">
              <legend className="text-readout text-muted-foreground">
                Notebook
              </legend>
              <div className="flex flex-wrap gap-2">
                {[{ id: "all", name: "All notebooks" }, ...notebooks].map(
                  (option) => (
                    <FilterChip
                      key={option.id}
                      active={notebookFilter === option.id}
                      onClick={() => onNotebookFilterChange(option.id)}
                    >
                      <span className="max-w-[12rem] truncate">
                        {option.name}
                      </span>
                    </FilterChip>
                  ),
                )}
              </div>
            </fieldset>
          )}

          <div className="mt-auto flex items-center justify-between gap-3 pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                onTimeFilterChange("all");
                onMoodFilterChange("all");
                onNotebookFilterChange("all");
              }}
              disabled={activeCount === 0}
            >
              Clear all
            </Button>
            <Button onClick={() => setFiltersOpen(false)}>Show entries</Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
