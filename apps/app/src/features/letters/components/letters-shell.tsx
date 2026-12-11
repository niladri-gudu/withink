"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@withink/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@withink/ui/dialog";
import { IconButton } from "@withink/ui/icon-button";
import { cn } from "@withink/utils";
import {
  CalendarClock,
  Loader2,
  Lock,
  Mail,
  MailOpen,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useAppReducedMotion } from "@/features/settings/appearance/use-app-reduced-motion";
import { toast } from "sonner";

import { decryptText, isCiphertext } from "@/lib/crypto-client";
import { formatDisplayDate } from "@/lib/utils/date";
import { useEncryption } from "@/providers/encryption-provider";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/features/app-shell/components/page-header";
import { UpgradeDialog } from "@/features/billing/components/upgrade-dialog";
import type { ResolvedPlan } from "@/features/billing/config/plans";

import {
  deleteLetterAction,
  getLetterForComposeAction,
  listLettersAction,
  revealLetterAction,
} from "../actions/letter-actions";
import { countdownFor, isDelivered } from "../lib/letter-rules";
import type { LetterMetaRecord } from "../services/letter-service";

interface LettersShellProps {
  initialLetters: LetterMetaRecord[];
  plan: ResolvedPlan;
  limit: number;
  /** Server-resolved viewer-local today (YYYY-MM-DD). */
  today: string;
  /** Whether the account stores client-encrypted content (ZK). */
  accountEncrypted: boolean;
  /** Set when compose bounced back because the letter can't be edited. */
  notice?: "unavailable" | null;
}

/**
 * The letter mark: a closed envelope reads "waiting", an open one reads
 * "opened". A small square glyph on the hairline — the reader dialog keeps
 * the single wax-seal moment for itself.
 */
function EnvelopeMark({ open = false }: { open?: boolean }) {
  const Icon = open ? MailOpen : Mail;
  return (
    <span
      aria-hidden="true"
      className={
        open
          ? "border-border text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md border"
          : "border-accent/40 bg-accent-soft text-accent flex size-9 shrink-0 items-center justify-center rounded-md border"
      }
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function LettersShell({
  initialLetters,
  plan,
  limit,
  today,
  accountEncrypted,
  notice = null,
}: LettersShellProps) {
  const [letters, setLetters] = useState(initialLetters);
  const [paywallOpen, setPaywallOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LetterMetaRecord | null>(
    null,
  );
  const [readerId, setReaderId] = useState<string | null>(null);
  /** The letter currently being unsealed (drives the one signature moment). */
  const [unsealingId, setUnsealingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const { isClientEncrypted, masterKey } = useEncryption();
  const encrypted = accountEncrypted && isClientEncrypted;

  // ZK titles arrive as ciphertext in the RSC stream; decrypt locally once
  // the master key lands. Plaintext accounts read straight through.
  const [decryptedTitles, setDecryptedTitles] = useState<
    Record<string, string>
  >({});
  const titlesReady =
    !encrypted || Object.keys(decryptedTitles).length >= letters.length;

  useEffect(() => {
    if (!encrypted || !masterKey) return;
    let cancelled = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const letter of letters) {
        if (letter.title && isCiphertext(letter.title)) {
          try {
            next[letter.id] = await decryptText(letter.title, masterKey);
          } catch {
            next[letter.id] = "";
          }
        } else {
          next[letter.id] = letter.title;
        }
        if (cancelled) return;
      }
      setDecryptedTitles(next);
    })();
    return () => {
      cancelled = true;
    };
    // Re-run when the set changes (create/delete).
  }, [encrypted, masterKey, letters]);

  const titleOf = useCallback(
    (letter: LetterMetaRecord) =>
      encrypted ? (decryptedTitles[letter.id] ?? "") : letter.title,
    [encrypted, decryptedTitles],
  );

  const active = useMemo(
    () =>
      letters
        .filter((l) => !isDelivered(l.unlockDate, today))
        .sort((a, b) => a.unlockDate.localeCompare(b.unlockDate)),
    [letters, today],
  );
  const arrived = useMemo(
    () =>
      letters
        .filter((l) => isDelivered(l.unlockDate, today))
        .sort((a, b) => b.unlockDate.localeCompare(a.unlockDate)),
    [letters, today],
  );
  const arrivedUnread = arrived.filter((l) => l.readAt === null);

  const activeCount = active.length;
  const atLimit = plan !== "pro" && activeCount >= limit;

  const refresh = () => {
    startTransition(async () => {
      const res = await listLettersAction();
      if (res.success && res.data) setLetters(res.data);
      router.refresh();
    });
  };

  const handleNewClick = () => {
    if (atLimit) {
      setPaywallOpen(true);
      return;
    }
    router.push("/letters/compose" as Parameters<typeof router.push>[0]);
  };

  const handleDelete = (target: LetterMetaRecord) => {
    setBusy(true);
    startTransition(async () => {
      const res = await deleteLetterAction(target.id);
      setBusy(false);
      if (!res.success) {
        toast.error(res.error ?? "Couldn't delete the letter.");
        return;
      }
      // Close the confirm popup FIRST — a success toast over a stuck dialog
      // reads like nothing happened.
      setDeleteTarget(null);
      setReaderId(null);
      toast.success("The letter was deleted. Its day is free again.");
      refresh();
    });
  };

  // First reveal of an arrived letter stamps readAt server-side.
  const openReader = (letter: LetterMetaRecord) => {
    const isNewArrival =
      isDelivered(letter.unlockDate, today) && letter.readAt === null;
    setReaderId(letter.id);
    if (isNewArrival) setUnsealingId(letter.id);
    if (isNewArrival) {
      startTransition(async () => {
        const res = await revealLetterAction(letter.id);
        if (!res.success) {
          if (res.code === "LETTER_SEALED") {
            toast.error(res.error ?? "This letter isn't ready to open yet.");
            return;
          }
          return;
        }
        setLetters((prev) =>
          prev.map((l) =>
            l.id === letter.id ? { ...l, readAt: new Date().toISOString() } : l,
          ),
        );
        router.refresh();
      });
    }
  };

  return (
    <div className="w-full space-y-10">
      <PageHeader
        runningHead="Letters"
        title="Letters to"
        accent="future you."
        description="Write today what you want to read later. Each letter opens on the day you choose — never before."
        action={
          <Button onClick={handleNewClick} className="h-11 gap-2 shrink-0">
            <Plus className="h-4 w-4" aria-hidden="true" /> New letter
          </Button>
        }
        today={today}
      />

      {notice === "unavailable" && <UnavailableNotice />}

      {/* Arrived and unopened: seals intact, waiting to be broken. */}
      {arrivedUnread.length > 0 && (
        <section aria-label="Letters that have arrived" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-h3 text-foreground">Arrived</h2>
            <p className="text-readout text-accent-text tabular-nums">
              {arrivedUnread.length} unopened
            </p>
          </div>
          <div className="border-border border-t" />
          <ul className="border-border divide-border divide-y border-b">
            {arrivedUnread.map((letter) => (
              <li key={letter.id}>
                <LetterSlip
                  letter={letter}
                  title={titlesReady ? titleOf(letter) : ""}
                  titlePending={!titlesReady}
                  note={`from ${formatDisplayDate(letter.createdAt.slice(0, 10), {
                    year: undefined,
                  })} / opened ${formatDisplayDate(letter.unlockDate, {
                    year: undefined,
                  })}`}
                  seal={<EnvelopeMark />}
                  arrived
                  onClick={() => openReader(letter)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Sealed: still traveling toward their day. */}
      <section aria-label="Sealed letters" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-h3 text-foreground">Sealed</h2>
          <p className="text-readout text-muted-foreground tabular-nums">
            {activeCount} active of {limit === Number.POSITIVE_INFINITY ? "∞" : limit}
          </p>
        </div>
        <div className="border-border border-t" />
        {active.length === 0 ? (
          <EmptyLetters onNew={handleNewClick} />
        ) : (
          <ul className="border-border divide-border divide-y border-b">
            {active.map((letter, index) => {
              const note = countdownFor(letter.unlockDate, today);
              // A sealed letter is invisible even to its author until its
              // day: the slip shows title + countdown, the body stays shut.
              return (
                <li key={letter.id}>
                  {letter.sealed ? (
                    <LetterSlip
                      letter={letter}
                      folio={`${index + 1}`.padStart(2, "0")}
                      title={titlesReady ? titleOf(letter) : ""}
                      titlePending={!titlesReady}
                      note={`${note.label} / ${formatDisplayDate(letter.unlockDate, {
                        year: "numeric",
                      })}`}
                      seal={<EnvelopeMark />}
                      onDelete={() => setDeleteTarget(letter)}
                    />
                  ) : (
                    <LetterSlip
                      letter={letter}
                      folio={`${index + 1}`.padStart(2, "0")}
                      title={titlesReady ? titleOf(letter) : ""}
                      titlePending={!titlesReady}
                      note="still being written"
                      seal={
                        <span
                          aria-hidden="true"
                          className="border-border text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md border border-dashed"
                        >
                          <Pencil className="h-4 w-4" />
                        </span>
                      }
                      onClick={() => openReader(letter)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Delivered archive */}
      {arrived.filter((l) => l.readAt !== null).length > 0 && (
        <section aria-label="Opened letters" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-h3 text-foreground">Opened</h2>
            <p className="text-readout text-muted-foreground tabular-nums">
              {arrived.filter((l) => l.readAt !== null).length} in the archive
            </p>
          </div>
          <div className="border-border border-t" />
          <ul className="border-border divide-border divide-y border-b">
            {arrived
              .filter((l) => l.readAt !== null)
              .map((letter) => (
                <li key={letter.id}>
                  <LetterSlip
                    letter={letter}
                    title={titlesReady ? titleOf(letter) : ""}
                    titlePending={!titlesReady}
                    note={`opened / ${formatDisplayDate(letter.unlockDate, {
                      year: undefined,
                    })}`}
                    seal={<EnvelopeMark open />}
                    muted
                    onClick={() => openReader(letter)}
                  />
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Reader — keyed by letterId so a switch remounts clean (no sync
          setState-in-effect). */}
      <LetterReaderDialog
        key={readerId ?? "closed"}
        letterId={readerId}
        unsealing={unsealingId !== null && unsealingId === readerId}
        onClose={() => {
          setReaderId(null);
          setUnsealingId(null);
        }}
        onDelete={(id) => {
          const target = letters.find((l) => l.id === id) ?? null;
          setReaderId(null);
          setUnsealingId(null);
          setDeleteTarget(target);
        }}
        encrypted={encrypted}
        today={today}
      />

      {/* Delete confirmation (the ONE destructive convention) */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete this letter?"
        description="Everything written in it will be gone for good. Its active slot is freed immediately."
        confirmLabel="Delete letter"
        pending={busy || pending}
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
        }}
      />

      <UpgradeDialog
        open={paywallOpen}
        onOpenChange={setPaywallOpen}
        reason="letters"
        plan={plan}
      />
    </div>
  );
}

/**
 * The compose-bounce notice: a quiet line explaining why the letter can't be
 * edited, dismissible without touching the URL history.
 */
function UnavailableNotice() {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;

  return (
    <div
      role="status"
      className="border-border flex items-start gap-3 border-y py-3"
    >
      <CalendarClock
        aria-hidden="true"
        className="text-accent mt-0.5 h-4 w-4 shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="text-body-small text-foreground">
          That letter can&apos;t be edited right now. It&apos;s already sealed
          or delivered, and those pages stay as they were written.
        </p>
      </div>
      <IconButton
        variant="ghost"
        aria-label="Dismiss notice"
        className="text-muted-foreground hover:text-foreground -my-2 shrink-0"
        onClick={() => setVisible(false)}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </IconButton>
    </div>
  );
}

function SlipMeta({ letter }: { letter: LetterMetaRecord }) {
  return (
    <span className="text-readout text-muted-foreground shrink-0 tabular-nums">
      {letter.wordCount > 0
        ? `${letter.wordCount} ${letter.wordCount === 1 ? "word" : "words"}`
        : "blank"}
    </span>
  );
}

/**
 * One letter as a ruled row: mark, folio, title, readout. Sealed letters are
 * inert rows — the body stays shut; arrived-unread rows carry the gold title.
 */
function LetterSlip({
  letter,
  title,
  titlePending,
  note,
  seal,
  folio,
  arrived = false,
  muted = false,
  onClick,
  onDelete,
}: {
  letter: LetterMetaRecord;
  title: string;
  titlePending: boolean;
  note: string;
  seal: React.ReactNode;
  folio?: string;
  arrived?: boolean;
  muted?: boolean;
  onClick?: () => void;
  onDelete?: () => void;
}) {
  const body = (
    <>
      {seal}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2.5">
          {folio && (
            <span
              aria-hidden="true"
              className={cn(
                "text-readout shrink-0 tabular-nums",
                arrived ? "text-accent-text" : "text-tick",
              )}
            >
              {folio}
            </span>
          )}
          {titlePending ? (
            <span className="bg-muted block h-4 w-1/2 animate-pulse rounded-sm" />
          ) : (
            <span
              className={cn(
                "text-title block truncate",
                arrived ? "text-accent-text" : "text-foreground",
                muted && "font-normal text-muted-foreground",
              )}
            >
              {title || "An untitled letter"}
            </span>
          )}
        </span>
        <span
          className={cn(
            "text-readout mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5",
            arrived ? "text-accent-text/80" : "text-muted-foreground",
          )}
        >
          {letter.sealed && (
            <Lock aria-hidden="true" className="h-3 w-3 shrink-0" />
          )}
          <span>{letter.sealed ? "sealed · " : ""}{note}</span>
        </span>
      </span>
    </>
  );

  if (!onClick) {
    // Sealed letters have no body access at all — not even for the author.
    // Deleting stays possible (the one mercy the envelope allows).
    return (
      <div
        aria-label={`${title || "An untitled letter"} — sealed until it opens`}
        className="flex items-center gap-4 py-4 select-none"
      >
        {body}
        {onDelete && (
          <IconButton
            variant="ghost"
            aria-label={`Delete ${title || "untitled letter"}`}
            className="text-muted-foreground hover:text-destructive shrink-0"
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>
    );
  }

  return (
    <div className="group flex items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center gap-4 py-4 text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
      >
        {body}
        <SlipMeta letter={letter} />
      </button>
    </div>
  );
}

function EmptyLetters({ onNew }: { onNew: () => void }) {
  return (
    <div className="border-border observation-field relative overflow-hidden border-b">
      <div className="relative flex max-w-lg flex-col items-start gap-3 py-10">
        <span className="text-readout text-tick">Nothing in transit</span>
        <p className="text-h3 text-foreground">
          No letters are on their way yet.
        </p>
        <p className="text-body-small text-muted-foreground">
          Write something your future self will thank you for. It will rest
          here, sealed, until the day you choose.
        </p>
        <Button onClick={onNew} className="mt-2 gap-2">
          <Plus className="h-4 w-4" aria-hidden="true" /> Write a letter
        </Button>
      </div>
    </div>
  );
}

interface ReaderState {
  loading: boolean;
  title: string;
  paragraphs: string[];
  unlockDate: string;
  sealed: boolean;
  id: string;
}

function LetterReaderDialog({
  letterId,
  unsealing,
  onClose,
  onDelete,
  encrypted,
  today,
}: {
  letterId: string | null;
  /** True when this opening is a first reveal — the seal breaks. */
  unsealing: boolean;
  onClose: () => void;
  onDelete: (letterId: string) => void;
  encrypted: boolean;
  today: string;
}) {
  const { masterKey } = useEncryption();
  const reduceMotion = useAppReducedMotion();
  // The dialog remounts per letterId (keyed by the parent), so mount-time
  // initializers are the reset path — no setState-in-effect resets.
  const [state, setState] = useState<ReaderState | null>(null);
  const [failed, setFailed] = useState(false);
  const [sealBroken, setSealBroken] = useState(!unsealing);

  useEffect(() => {
    if (!letterId) return;

    let cancelled = false;
    void (async () => {
      const res = await getLetterForComposeAction(letterId);
      if (cancelled) return;
      if (!res.success || !res.data) {
        setFailed(true);
        return;
      }
      const letter = res.data;
      let title = letter.title;
      let text = letter.contentText;
      if (encrypted && masterKey) {
        try {
          if (title && isCiphertext(title))
            title = await decryptText(title, masterKey);
          if (text && isCiphertext(text))
            text = await decryptText(text, masterKey);
        } catch {
          setFailed(true);
          return;
        }
      }
      if (cancelled) return;
      const paragraphs = (text || "")
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
      setState({
        loading: false,
        title,
        paragraphs,
        unlockDate: letter.unlockDate,
        sealed: letter.sealed,
        id: letter.id,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [letterId, encrypted, masterKey]);

  const note = state ? countdownFor(state.unlockDate, today) : null;

  return (
    <Dialog
      open={letterId !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent size="md" className="max-h-[85vh] overflow-y-auto">
        {failed ? (
          <DialogHeader>
            <DialogTitle>Something went wrong</DialogTitle>
            <DialogDescription>
              The letter couldn&apos;t be read just now. Try again in a moment.
            </DialogDescription>
          </DialogHeader>
        ) : !state || state.loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="text-accent h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            {/* THE signature moment: the wax seal breaks, the letter lifts. */}
            {!sealBroken && (
              <motion.div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center"
                initial={{ opacity: 1, scale: 1, rotate: 0, y: 0 }}
                animate={{
                  opacity: 0,
                  scale: 1.5,
                  rotate: reduceMotion ? 0 : -14,
                  y: reduceMotion ? 0 : -14,
                }}
                transition={
                  reduceMotion
                    ? { duration: 0 }
                    : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }
                }
                onAnimationComplete={() => setSealBroken(true)}
              >
                {/* The wax seal itself: embossed "w.", broken on first read. */}
                <span
                  aria-hidden="true"
                  className="bg-accent text-accent-foreground ring-accent-foreground/20 flex size-12 items-center justify-center rounded-full shadow-inner ring-1 ring-inset"
                >
                  <span className="font-serif text-base leading-none font-semibold italic">
                    w
                  </span>
                </span>
              </motion.div>
            )}
            <motion.div
              initial={
                unsealing && !sealBroken
                  ? { opacity: 0.35, scale: 0.985 }
                  : false
              }
              animate={{ opacity: 1, scale: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: 0.15 }
              }
            >
              <DialogHeader>
                <p className="text-readout text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                  {isDelivered(state.unlockDate, today) ? (
                    <>
                      <MailOpen aria-hidden="true" className="h-3 w-3 text-accent" />
                      <span className="text-accent-text">Opened</span>
                    </>
                  ) : (
                    <>
                      <Lock aria-hidden="true" className="h-3 w-3" />
                      <span>Still sealed</span>
                    </>
                  )}
                  <span aria-hidden="true">/</span>
                  <time dateTime={state.unlockDate}>
                    {formatDisplayDate(state.unlockDate, { year: "numeric" })}
                  </time>
                  {note && !isDelivered(state.unlockDate, today) && (
                    <>
                      <span aria-hidden="true">/</span>
                      <span>{note.label}</span>
                    </>
                  )}
                </p>
                <DialogTitle className="text-h2 text-foreground mt-2">
                  {state.title || "An untitled letter"}
                </DialogTitle>
              </DialogHeader>

              <div className="relative">
                <div className="border-border flex items-center gap-3 border-t pt-4">
                  <span className="text-readout text-tick">
                    {state.paragraphs.reduce(
                      (sum, p) => sum + p.split(/\s+/).filter(Boolean).length,
                      0,
                    )}{" "}
                    words
                  </span>
                  <span aria-hidden="true" className="bg-meridian h-px flex-1" />
                </div>
                <div className="mt-4 space-y-4">
                  {state.paragraphs.length === 0 ? (
                    <p className="text-body text-muted-foreground italic">
                      This letter is empty. The words never made it onto the
                      page.
                    </p>
                  ) : (
                    state.paragraphs.map((paragraph, index) => (
                      <p
                        key={index}
                        className="text-foreground font-serif text-[1.0625rem] leading-[1.8]"
                      >
                        {paragraph}
                      </p>
                    ))
                  )}
                </div>
              </div>

              <div className="border-border/60 mt-4 flex items-center justify-between border-t pt-4">
                <div className="flex items-center gap-2">
                  {!isDelivered(state.unlockDate, today) && !state.sealed && (
                    <Button asChild size="sm" variant="outline">
                      <Link
                        href={`/letters/compose?id=${state.id}` as Route}
                        onClick={onClose}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Link>
                    </Button>
                  )}
                  {!isDelivered(state.unlockDate, today) && state.sealed && (
                    <span className="text-readout text-muted-foreground inline-flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5" /> resting
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label="Delete letter"
                    onClick={() => onDelete(state.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={onClose}
                    className="h-9"
                  >
                    Close
                  </Button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
