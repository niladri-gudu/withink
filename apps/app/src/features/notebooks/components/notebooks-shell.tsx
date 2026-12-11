"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@withink/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";
import { IconButton } from "@withink/ui/icon-button";
import { Input } from "@withink/ui/input";
import { cn } from "@withink/utils";
import { ArrowRight, BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ROUTES } from "@/constants/routes";
import { formatDisplayDate } from "@/lib/utils/date";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/features/app-shell/components/page-header";
import { UpgradeDialog } from "@/features/billing/components/upgrade-dialog";
import type { ResolvedPlan } from "@/features/billing/config/plans";
import { useLocalNotebooks } from "@/features/journal/hooks/use-local-notebooks";
import { useLocalPlan } from "@/features/profile/use-local-plan";

import {
  createNotebookAction,
  deleteNotebookAction,
  listNotebooksAction,
  renameNotebookAction,
  setDefaultNotebookAction,
} from "../actions/notebook-actions";
import type { NotebookSummary } from "../services/notebook-service";
import { notebookNameSchema } from "../validation/notebook-schema";

interface NotebooksShellProps {
  /** Server-seeded list for legacy accounts; encrypted accounts read cache. */
  initialNotebooks?: NotebookSummary[];
  /** The viewer's plan notebook cap (1 / 3 / 10); read locally when omitted. */
  limit?: number;
  /** Server-resolved plan; read from the local profile when omitted. */
  plan?: ResolvedPlan;
  /** True for zero-knowledge accounts: seed from IndexedDB + refresh behind. */
  accountEncrypted?: boolean;
  /** Server-resolved viewer-local today (YYYY-MM-DD) for the readout line. */
  today?: string;
}

type NameFormValues = { name: string };

// zodResolver needs an object schema; the field reuses the canonical name rule.
const nameFormSchema = z.object({ name: notebookNameSchema });

function toIsoDay(iso: string): string {
  return iso.slice(0, 10);
}

export function NotebooksShell({
  initialNotebooks = [],
  limit,
  plan,
  accountEncrypted = false,
  today,
}: NotebooksShellProps) {
  const localPlan = useLocalPlan();
  const localNotebooks = useLocalNotebooks(accountEncrypted);
  const effectivePlan = plan ?? localPlan.plan;
  const effectiveLimit = limit ?? localPlan.notebookLimit;
  const [serverNotebooks, setServerNotebooks] = useState(initialNotebooks);
  // Encrypted accounts paint from the local store; legacy accounts (and the
  // rollout-off path) keep the server-seeded list in component state.
  const notebooks = accountEncrypted
    ? localNotebooks.notebooks
    : serverNotebooks;
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<NotebookSummary | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<NotebookSummary | null>(
    null,
  );
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const atLimit = notebooks.length >= effectiveLimit;

  // Whole-card navigation: the shelf is a table of contents — tapping a
  // notebook opens its timeline. Buttons inside stop propagation.
  const openNotebook = (notebookId: string) => {
    router.push(
      `${ROUTES.APP.ENTRIES}?notebook=${notebookId}` as Parameters<
        typeof router.push
      >[0],
    );
  };

  const refresh = () => {
    startTransition(async () => {
      const res = await listNotebooksAction();
      if (res.success && res.data) {
        setServerNotebooks(res.data);
        if (accountEncrypted) localNotebooks.persist(res.data);
      }
    });
  };

  // Option A (locked): the New Notebook control stays visible and tappable
  // at the limit — tapping opens the paywall (Free/Plus) or the calm
  // informational dialog (Pro at the hard cap of ten).
  const handleNewClick = () => {
    if (!atLimit) {
      setCreateOpen(true);
      return;
    }
    if (effectivePlan === "pro") {
      setPaywallOpen(true); // renders as the informational cap dialog
      return;
    }
    setPaywallOpen(true);
  };

  const handleSetDefault = (target: NotebookSummary) => {
    setBusy(true);
    startTransition(async () => {
      const res = await setDefaultNotebookAction(target.id);
      setBusy(false);
      if (!res.success) {
        toast.error(res.error ?? "Couldn't update the default notebook.");
        return;
      }
      toast.success(`New pages now land in “${target.name}”.`);
      refresh();
    });
  };

  const limitLabel = Number.isFinite(effectiveLimit)
    ? `${effectiveLimit}`
    : "∞";

  return (
    <div className="w-full space-y-10">
      <PageHeader
        runningHead="Notebooks"
        title="Your"
        accent="notebooks."
        description="Each day's reflection is filed into one notebook. Reading and writing stay unlimited everywhere."
        today={today}
        action={
          <Button asChild variant="outline" className="gap-2">
            <Link href={ROUTES.APP.ENTRIES}>
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              Browse entries
            </Link>
          </Button>
        }
      />

      <section aria-labelledby="notebook-index-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h2 id="notebook-index-heading" className="text-h3 text-foreground">
            Index
          </h2>
          <p className="text-readout text-muted-foreground tabular-nums">
            {notebooks.length} of {limitLabel} used
            {atLimit ? " / at your limit" : ""}
          </p>
        </div>
        <div className="border-border border-t" />

        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy={pending}>
          {notebooks.map((notebook, index) => (
            <li key={notebook.id} className="min-w-0">
              <NotebookPlate
                notebook={notebook}
                folio={String(index + 1).padStart(2, "0")}
                busy={pending || busy}
                onOpen={() => openNotebook(notebook.id)}
                onSetDefault={() => handleSetDefault(notebook)}
                onRename={() => setRenameTarget(notebook)}
                onDelete={() => setDeleteTarget(notebook)}
              />
            </li>
          ))}
          <li className="min-w-0">
            <NewNotebookPlate
              atLimit={atLimit}
              limit={effectiveLimit}
              disabled={pending}
              onClick={handleNewClick}
            />
          </li>
        </ul>
      </section>

      <NameDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="A fresh notebook"
        description="Give it a name — a place for dreams, work, gratitude, whatever deserves its own spine."
        submitLabel="Create"
        pending={pending}
        onSubmit={(name) => {
          startTransition(async () => {
            const res = await createNotebookAction(name);
            if (!res.success) {
              if (res.code === "NOTEBOOK_LIMIT_REACHED") {
                setCreateOpen(false);
                setPaywallOpen(true);
                return;
              }
              toast.error(res.error ?? "Couldn't create that notebook.");
              return;
            }
            setCreateOpen(false);
            toast.success(`“${res.data?.name}” is on your shelf.`);
            refresh();
          });
        }}
      />

      <NameDialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
        title={`Rename “${renameTarget?.name ?? ""}”`}
        description="The spine label changes; everything filed inside stays put."
        submitLabel="Rename"
        pending={pending}
        initialValue={renameTarget?.name ?? ""}
        onSubmit={(name) => {
          const target = renameTarget;
          if (!target) return;
          startTransition(async () => {
            const res = await renameNotebookAction(target.id, name);
            if (!res.success) {
              toast.error(res.error ?? "Couldn't rename that notebook.");
              return;
            }
            setRenameTarget(null);
            toast.success("Renamed.");
            refresh();
          });
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Delete “${deleteTarget?.name ?? ""}”?`}
        description="Only an empty notebook can be removed — move its entries first. Nothing you've written is ever deleted with the shelf."
        confirmLabel="Delete notebook"
        pending={pending}
        onConfirm={() => {
          const target = deleteTarget;
          if (!target) return;
          startTransition(async () => {
            const res = await deleteNotebookAction(target.id);
            if (!res.success) {
              toast.error(res.error ?? "Couldn't delete that notebook.");
              setDeleteTarget(null);
              return;
            }
            setDeleteTarget(null);
            toast.success("The shelf has room again.");
            refresh();
          });
        }}
      />

      <UpgradeDialog
        open={paywallOpen}
        onOpenChange={setPaywallOpen}
        reason="notebooks"
        plan={effectivePlan}
      />
    </div>
  );
}

interface NotebookPlateProps {
  notebook: NotebookSummary;
  folio: string;
  busy: boolean;
  onOpen: () => void;
  onSetDefault: () => void;
  onRename: () => void;
  onDelete: () => void;
}

/**
 * One notebook as a flat plate on a hairline: folio numeral, name, filing
 * count, then a footer of actions. The default notebook carries a gold tick
 * edge and a "new pages land here" mark — an element, never a coloured border.
 */
function NotebookPlate({
  notebook,
  folio,
  busy,
  onOpen,
  onSetDefault,
  onRename,
  onDelete,
}: NotebookPlateProps) {
  const written = notebook.lastWrittenAt
    ? formatDisplayDate(toIsoDay(notebook.lastWrittenAt), {
        month: "short",
        day: "numeric",
      })
    : null;

  return (
    <div
      className="focus-within:border-accent/70 hover:border-accent/50 group bg-card border-border relative flex h-full flex-col overflow-hidden rounded-lg border transition-colors"
    >
      {notebook.isDefault && (
        <span
          aria-hidden="true"
          className="bg-accent absolute top-0 left-0 h-full w-[3px]"
        />
      )}

      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <span
          className={cn(
            "text-readout tabular-nums",
            notebook.isDefault ? "text-accent" : "text-tick",
          )}
        >
          No. {folio}
        </span>
        {notebook.isDefault && (
          <span className="text-readout text-accent-text inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="bg-accent size-1.5 rounded-full" />
            Active
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onOpen}
        className="focus-visible:ring-ring mt-2 flex cursor-pointer items-start gap-3 px-5 text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
        aria-label={`Open ${notebook.name} entries`}
      >
        <span className="min-w-0 flex-1">
          <span className="text-title text-foreground block break-words">
            {notebook.name}
          </span>
          <span className="text-readout text-muted-foreground mt-1.5 block tabular-nums">
            {notebook.entryCount === 1
              ? "1 entry"
              : `${notebook.entryCount} entries`}
            {written ? ` / last ${written}` : " / empty"}
          </span>
        </span>
        <ArrowRight
          aria-hidden="true"
          className="text-tick group-hover:text-accent mt-1 h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5"
        />
      </button>

      {notebook.isDefault && (
        <p className="text-caption text-accent-text mt-2 px-5">
          New pages land here.
        </p>
      )}

      <div className="border-border mt-auto flex items-center gap-1 border-t px-2 py-1.5">
        {!notebook.isDefault && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onSetDefault}
            className="text-muted-foreground hover:text-foreground"
          >
            Make default
          </Button>
        )}
        <span className="flex-1" />
        <IconButton
          variant="ghost"
          aria-label={`Rename ${notebook.name}`}
          title="Rename"
          className="text-muted-foreground hover:text-foreground"
          disabled={busy}
          onClick={onRename}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </IconButton>
        <IconButton
          variant="ghost"
          aria-label={`Delete ${notebook.name}`}
          title="Delete"
          className="text-muted-foreground hover:text-destructive"
          disabled={busy}
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </IconButton>
      </div>
    </div>
  );
}

/** The shelf's next slot. At the limit it still opens the upgrade path. */
function NewNotebookPlate({
  atLimit,
  limit,
  disabled,
  onClick,
}: {
  atLimit: boolean;
  limit: number;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="group border-border hover:border-accent/60 hover:bg-accent-soft/30 focus-visible:ring-ring flex h-full min-h-40 w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-5 py-8 text-center transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
    >
      <Plus
        aria-hidden="true"
        className="text-muted-foreground group-hover:text-accent h-5 w-5 transition-colors"
      />
      <span className="min-w-0">
        <span className="text-title text-foreground block">
          {atLimit ? "Add another notebook" : "New notebook"}
        </span>
        <span className="text-caption mt-1 block">
          {atLimit
            ? Number.isFinite(limit)
              ? `Your plan holds ${limit}. Upgrade to add more.`
              : "Then name it, and file entries into it."
            : "A separate place for dreams, work, or gratitude."}
        </span>
      </span>
    </button>
  );
}

interface NameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  initialValue?: string;
  pending: boolean;
  onSubmit: (name: string) => void;
}

/** Single-field create/rename form (react-hook-form + zod, per convention). */
function NameDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  initialValue = "",
  pending,
  onSubmit,
}: NameDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<NameFormValues>({
    resolver: zodResolver(nameFormSchema),
    defaultValues: { name: initialValue },
  });

  // Re-seed the field each time the dialog opens for a different target.
  const [seededFor, setSeededFor] = useState<string | null>(null);
  const seedKey = `${title}:${initialValue}`;
  if (open && seededFor !== seedKey) {
    setSeededFor(seedKey);
    reset({ name: initialValue });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={handleSubmit((values) => onSubmit(values.name))}
        >
          <div className="space-y-1.5">
            <Input
              {...register("name")}
              placeholder="Notebook name"
              maxLength={60}
              autoFocus
              aria-label="Notebook name"
              aria-invalid={!!errors.name}
            />
            {errors.name && (
              <p className="text-destructive text-caption">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
