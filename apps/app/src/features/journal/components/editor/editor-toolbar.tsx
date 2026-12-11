"use client";

import { useCallback, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Button } from "@withink/ui/button";
import {
  Bold,
  Headphones,
  Image as ImageIcon,
  Italic,
  Keyboard,
  Link as LinkIcon,
  List,
  Minimize2,
  Plus,
  Redo,
  SquareCheck,
  Underline,
  Undo,
} from "lucide-react";
import { toast } from "sonner";

import { decideInlineImageFallback } from "@/lib/inline-image";
import { useEncryption } from "@/providers/encryption-provider";
import { UpgradeDialog } from "@/features/billing/components/upgrade-dialog";

import { useFormatState } from "./format-state";
import { FormattingSheet, type FormatAction } from "./formatting-sheet";
import { LinkDialog } from "./link-dialog";

interface ToolbarProps {
  editor: Editor;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  typewriterEnabled?: boolean;
  onToggleTypewriter?: () => void;
  ambientSound?: "none" | "rain" | "library" | "forest";
  onChangeAmbientSound?: (
    sound: "none" | "rain" | "library" | "forest",
  ) => void;
  /** The caret sits in a block the primary row cannot express (heading…). */
  blockStateActive?: boolean;
}

// Module scope counter for unique tempIds to avoid calling Date.now() inside the component
let uploadCounter = 0;
function generateTempId(): string {
  uploadCounter += 1;
  return `upload-${uploadCounter}`;
}

function ToolbarButton({
  onClick,
  active,
  pressed,
  disabled,
  title,
  className,
  children,
}: {
  onClick: () => void;
  /** Visual "on" state (accent tint). */
  active?: boolean;
  /**
   * Pressed-toggle semantics. Pass `true` on formatting toggles so assistive
   * tech announces the on/off state; omit it entirely for action buttons
   * (undo, link, clear, image…) so they are never read as toggles.
   */
  pressed?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-pressed={pressed}
      onMouseDown={(e) => {
        e.preventDefault();
      }}
      onClick={() => {
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate(10);
        }
        onClick();
      }}
      disabled={disabled}
      title={title}
      aria-label={title}
      // 44px visible square on phones (the primary writing controls), the
      // denser 32px control only where a mouse is expected.
      className={`relative h-11 w-11 shrink-0 cursor-pointer touch-manipulation rounded-md p-0 sm:h-8 sm:w-8 ${
        active
          ? "bg-accent-soft text-foreground"
          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground active:bg-muted"
      } ${disabled ? "cursor-not-allowed opacity-30" : ""} ${className ?? ""}`}
    >
      {children}
    </Button>
  );
}

function Divider() {
  return (
    <div
      aria-hidden="true"
      // On phones the 44px targets need the full 320px row; the spacing alone
      // keeps the groups legible. Dividers return with the denser desktop row.
      className="bg-border/70 mx-1 hidden h-4 w-px shrink-0 self-center sm:block"
    />
  );
}

export function EditorToolbar({
  editor,
  isFocusMode,
  onToggleFocusMode,
  typewriterEnabled = false,
  onToggleTypewriter,
  ambientSound = "none",
  onChangeAmbientSound,
  blockStateActive,
}: ToolbarProps) {
  const state = useFormatState(editor);
  const { isClientEncrypted } = useEncryption();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const [linkHasExisting, setLinkHasExisting] = useState(false);
  // Gate #2 paywall: quota-rejected photo uploads open the upgrade dialog
  // instead of falling back to a base64 embed.
  const [storagePaywallOpen, setStoragePaywallOpen] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);

  // Seeds + opens the link dialog from whatever the selection carries.
  const openLinkDialog = useCallback(() => {
    const existing = editor.getAttributes("link").href ?? "";
    setLinkHref(existing);
    setLinkHasExisting(!!existing);
    setSheetOpen(false);
    setLinkOpen(true);
  }, [editor]);

  // Runs from the formatting sheet. Link opens its dialog (after the sheet
  // closes so Radix can hand focus over cleanly); image MUST call
  // input.click() synchronously inside the user gesture — iOS Safari drops
  // file choosers opened outside the gesture — and only then closes.
  const handleFormatSelect = useCallback(
    (action: FormatAction) => {
      switch (action) {
        case "h1":
          editor.chain().focus().toggleHeading({ level: 1 }).run();
          break;
        case "h2":
          editor.chain().focus().toggleHeading({ level: 2 }).run();
          break;
        case "h3":
          editor.chain().focus().toggleHeading({ level: 3 }).run();
          break;
        case "strike":
          editor.chain().focus().toggleStrike().run();
          break;
        case "highlight":
          editor.chain().focus().toggleHighlight().run();
          break;
        case "orderedList":
          editor.chain().focus().toggleOrderedList().run();
          break;
        case "taskList":
          editor.chain().focus().toggleTaskList().run();
          break;
        case "quote":
          editor.chain().focus().toggleBlockquote().run();
          break;
        case "code":
          editor.chain().focus().toggleCodeBlock().run();
          break;
        case "clear":
          editor.chain().focus().unsetAllMarks().clearNodes().run();
          break;
        case "link":
          openLinkDialog();
          return;
        case "unlink":
          editor.chain().focus().unsetLink().run();
          break;
        case "image":
          imageInputRef.current?.click();
          setSheetOpen(false);
          return;
      }
      setSheetOpen(false);
    },
    [editor, openLinkDialog],
  );

  const cycleAmbient = () => {
    if (!onChangeAmbientSound) return;
    const sequence: ("none" | "rain" | "library" | "forest")[] = [
      "none",
      "rain",
      "library",
      "forest",
    ];
    const currentIndex = sequence.indexOf(ambientSound);
    const nextIndex = (currentIndex + 1) % sequence.length;
    const nextSound = sequence[nextIndex]!;
    onChangeAmbientSound(nextSound);

    const labels = {
      none: "Ambient Sound: Off",
      rain: "Ambient Sound: Soft Rain",
      library: "Ambient Sound: Library Whir",
      forest: "Ambient Sound: Forest Wind",
    };
    toast.success(labels[nextSound]);
  };

  const addImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const tempId = generateTempId();

    // Insert loading placeholder
    editor
      .chain()
      .focus()
      .setImage({ src: "/uploading.png", alt: tempId })
      .run();

    // Embed the file we actually tried to upload (normally the compressed
    // WebP), never the untouched original.
    let uploadFile: File = file;

    try {
      // Compress the image before uploading (resizes to 1600px WebP at 80% quality)
      const { compressImage } = await import("@/lib/image-compressor");
      uploadFile = await compressImage(file);

      const res = await fetch("/api/media/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: uploadFile.name,
          contentType: uploadFile.type,
          size: uploadFile.size,
        }),
      });

      if (!res.ok) {
        // Quota rejection: paywall moment, not a generic failure.
        if (res.status === 507) {
          removePlaceholder(tempId);
          setStoragePaywallOpen(true);
          return;
        }
        throw new Error("Upload URL failed");
      }

      const { presignedUrl, publicUrl } = await res.json();

      const upload = await fetch(presignedUrl, {
        method: "PUT",
        body: uploadFile,
        headers: { "Content-Type": uploadFile.type },
      });
      // A rejected PUT must not be treated as a successful upload.
      if (!upload.ok) throw new Error("Upload failed");

      replacePlaceholder(tempId, publicUrl);
      toast.success("Image uploaded successfully");
    } catch {
      const fallback = decideInlineImageFallback({
        isClientEncrypted,
        bytes: uploadFile.size,
      });
      if (!fallback.allowed) {
        // Too large to embed safely once encrypted. Remove the placeholder and
        // explain instead of leaving an image that quietly fails to sync.
        removePlaceholder(tempId);
        toast.error("Image could not be uploaded. Try a smaller photo.");
        return;
      }

      // Fallback base64
      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        const base64Url = readerEvent.target?.result as string;
        if (base64Url) {
          replacePlaceholder(tempId, base64Url);
          toast.success("Image embedded locally");
        } else {
          removePlaceholder(tempId);
          toast.error("Image could not be uploaded.");
        }
      };
      reader.readAsDataURL(uploadFile);
    }
  };

  function replacePlaceholder(placeholderAlt: string, finalSrc: string) {
    const { state: docState } = editor;
    docState.doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs.alt === placeholderAlt) {
        editor
          .chain()
          .focus()
          .deleteRange({ from: pos, to: pos + node.nodeSize })
          .setImage({ src: finalSrc })
          .run();
      }
    });
  }

  function removePlaceholder(placeholderAlt: string) {
    const { state: docState } = editor;
    docState.doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs.alt === placeholderAlt) {
        editor
          .chain()
          .deleteRange({ from: pos, to: pos + node.nodeSize })
          .run();
      }
    });
  }

  // The "More" trigger stands in for the whole kit (headings, blocks, link,
  // image…) at every size, so it wears a marker whenever a quieter option is
  // on or the caret sits in a block the primary row cannot express.
  const moreActive =
    !!blockStateActive ||
    state.isH1 ||
    state.isH2 ||
    state.isH3 ||
    state.isStrike ||
    state.isHighlight ||
    state.isOrderedList ||
    state.isBlockquote ||
    state.isCodeBlock ||
    state.isCode;

  return (
    <>
      <div
        role="toolbar"
        aria-label="Formatting options"
        className="no-scrollbar flex w-full min-w-0 items-center gap-0.5 overflow-x-auto px-1.5 py-1 sm:w-auto sm:overflow-visible"
      >
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          <ToolbarButton
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!state.canUndo}
            title="Undo (Ctrl+Z)"
          >
            <Undo className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!state.canRedo}
            title="Redo (Ctrl+Y)"
          >
            <Redo className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBold().run()}
            active={state.isBold || undefined}
            pressed={state.isBold}
            title="Bold (Ctrl+B)"
          >
            <Bold className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleItalic().run()}
            active={state.isItalic || undefined}
            pressed={state.isItalic}
            title="Italic (Ctrl+I)"
          >
            <Italic className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            active={state.isUnderline || undefined}
            pressed={state.isUnderline}
            title="Underline (Ctrl+U)"
          >
            <Underline className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            active={state.isBulletList || undefined}
            pressed={state.isBulletList}
            title="Bullet list"
          >
            <List className="h-4 w-4" />
          </ToolbarButton>
          {/* Checklist, link and image also live in the "+" sheet, so phones
              can drop them from the primary row and still keep every one-tap
              target at 44px without clipping the row. */}
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleTaskList().run()}
            active={state.isTaskList || undefined}
            pressed={state.isTaskList}
            title="Checklist"
            className="hidden sm:inline-flex"
          >
            <SquareCheck className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <ToolbarButton
            onClick={openLinkDialog}
            active={state.isLink || undefined}
            title={state.isLink ? "Edit link" : "Add link"}
            className="hidden sm:inline-flex"
          >
            <LinkIcon className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => imageInputRef.current?.click()}
            title="Add image"
            className="hidden sm:inline-flex"
          >
            <ImageIcon className="h-4 w-4" />
          </ToolbarButton>

          {/* Zen extras are phone-reachable from the "+" sheet instead of
              widening this row. */}
          {isFocusMode && onToggleTypewriter && (
            <ToolbarButton
              onClick={onToggleTypewriter}
              active={typewriterEnabled || undefined}
              pressed={typewriterEnabled}
              title={
                typewriterEnabled
                  ? "Mute key clicks"
                  : "Key clicks while writing"
              }
              className="hidden sm:inline-flex"
            >
              <Keyboard className="h-4 w-4" />
            </ToolbarButton>
          )}
          {isFocusMode && onChangeAmbientSound && (
            <ToolbarButton
              onClick={cycleAmbient}
              active={ambientSound !== "none" || undefined}
              pressed={ambientSound !== "none"}
              title="Ambient sound: Off, Rain, Library, Forest"
              className="hidden sm:inline-flex"
            >
              <Headphones className="h-4 w-4" />
            </ToolbarButton>
          )}
        </div>

        <Divider />

        {/* Everything quieter than the primary marks — headings, strike,
            highlight, numbered list, quote, code, clear — lives behind the
            sheet, at every size. A caret inside one of those blocks puts a
            signal dot on the trigger. */}
        <ToolbarButton
          onClick={() => setSheetOpen(true)}
          active={moreActive || undefined}
          title="More formatting"
        >
          <Plus className="h-4 w-4" />
          {moreActive && (
            <span
              aria-hidden="true"
              className="bg-accent absolute top-1.5 right-1.5 h-1 w-1 rounded-full"
            />
          )}
        </ToolbarButton>

        {/* Zen exit stays reachable from inside the toolbar too. */}
        {onToggleFocusMode && isFocusMode && (
          <ToolbarButton onClick={onToggleFocusMode} title="Exit focus mode">
            <Minimize2 className="h-4 w-4" />
          </ToolbarButton>
        )}
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={addImage}
        aria-hidden="true"
        tabIndex={-1}
      />

      <FormattingSheet
        editor={editor}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        onSelect={handleFormatSelect}
        focusTools={
          isFocusMode && onToggleTypewriter && onChangeAmbientSound
            ? {
                typewriterEnabled,
                onToggleTypewriter,
                ambientSound,
                onCycleAmbient: cycleAmbient,
              }
            : undefined
        }
      />

      <LinkDialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        editor={editor}
        href={linkHref}
        onHrefChange={setLinkHref}
        hasExistingLink={linkHasExisting}
      />

      <UpgradeDialog
        open={storagePaywallOpen}
        onOpenChange={setStoragePaywallOpen}
        reason="storage"
      />
    </>
  );
}
