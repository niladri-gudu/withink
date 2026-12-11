/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { createEditorExtensions } from "@withink/editor";
import { toast } from "sonner";

import { decideInlineImageFallback } from "@/lib/inline-image";
import { useEncryption } from "@/providers/encryption-provider";
import { UpgradeDialog } from "@/features/billing/components/upgrade-dialog";

import { syncFocusDimming } from "./focus-mode";

let uploadCounter = 0;
function generateTempId(): string {
  uploadCounter += 1;
  return `upload-${uploadCounter}`;
}

// Serializing the whole document (getHTML/getText/getJSON) is O(doc) work that
// must not run on every keystroke. Emit snapshots on a trailing debounce; the
// autosave hook already debounces by 1500ms, so nothing is ever lost, and we
// flush on blur so navigation always carries the latest content.
const SNAPSHOT_DEBOUNCE_MS = 400;

interface EditorProps {
  content?: any;
  onChange?: (data: { html: string; text: string; json: any }) => void;
  onEditorReady?: (editor: any) => void;
  /** Focus mode: dim every block but the one under the caret. */
  focusMode?: boolean;
  /**
   * Reading mode. The SAME editor instance is kept mounted and made
   * non-editable — there is no second renderer, so formatting, images and
   * cursor-free selection behave exactly like the writing view.
   */
  editable?: boolean;
}

function getEditorSnapshot(editorInstance: any) {
  const html = editorInstance.getHTML();
  return {
    html: html === "<p></p>" ? "" : html,
    text: editorInstance.getText().trim(),
    json: editorInstance.getJSON(),
  };
}

function TiptapEditor({
  content = "",
  onChange,
  onEditorReady,
  focusMode = false,
  editable = true,
}: EditorProps) {
  const onChangeRef = useRef(onChange);
  const onEditorReadyRef = useRef(onEditorReady);
  const editorRef = useRef<any>(null);
  const focusModeRef = useRef(focusMode);
  const editableRef = useRef(editable);
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { isClientEncrypted } = useEncryption();
  // The paste/drop handlers are created once with the first render, so the
  // upload path reads encryption from a ref rather than a stale closure.
  const isClientEncryptedRef = useRef(isClientEncrypted);
  // Gate #2 paywall: a photo upload rejected for storage quota opens the
  // upgrade dialog instead of silently embedding a base64 copy.
  const [storagePaywallOpen, setStoragePaywallOpen] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
    onEditorReadyRef.current = onEditorReady;
    focusModeRef.current = focusMode;
    editableRef.current = editable;
    isClientEncryptedRef.current = isClientEncrypted;
  });

  // Focus mode follows the live ProseMirror DOM, re-applied after every
  // transaction (typing moves the active paragraph) and when the shell
  // toggles it. The document itself is never touched. Dimming is meaningless
  // without a caret, so reading mode suppresses it.
  useEffect(() => {
    const current = editorRef.current;
    const view = current && !current.isDestroyed ? current.view : null;
    if (view) syncFocusDimming(view, focusMode && editable);
  }, [focusMode, editable]);

  const applyFocusDimming = useCallback(() => {
    const current = editorRef.current;
    const view = current && !current.isDestroyed ? current.view : null;
    if (view) {
      syncFocusDimming(view, focusModeRef.current && editableRef.current);
    }
  }, []);

  const flushSnapshot = useCallback(() => {
    if (snapshotTimerRef.current) {
      clearTimeout(snapshotTimerRef.current);
      snapshotTimerRef.current = null;
    }
    // Cleanup order during navigation can destroy the view before this
    // unmount flush runs; a destroyed editor has no document to serialize.
    const current = editorRef.current;
    if (current && !current.isDestroyed) {
      onChangeRef.current?.(getEditorSnapshot(current));
    }
  }, []);

  const scheduleSnapshot = useCallback(() => {
    if (snapshotTimerRef.current) {
      clearTimeout(snapshotTimerRef.current);
    }
    snapshotTimerRef.current = setTimeout(() => {
      snapshotTimerRef.current = null;
      const current = editorRef.current;
      if (current && !current.isDestroyed) {
        onChangeRef.current?.(getEditorSnapshot(current));
      }
    }, SNAPSHOT_DEBOUNCE_MS);
  }, []);

  // Flush a pending snapshot when the tab hides or the page unloads so a
  // debounced save never runs from stale content (some unload paths fire
  // pagehide without a preceding visibilitychange). On unmount, flush instead
  // of clearing — dropping the timer used to lose up to ~400ms of typing on
  // date navigation.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushSnapshot();
      }
    };
    const handlePageHide = () => {
      flushSnapshot();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      if (snapshotTimerRef.current) {
        flushSnapshot();
      }
    };
  }, [flushSnapshot]);

  const editor = useEditor({
    extensions: createEditorExtensions(),
    content,
    editorProps: {
      attributes: {
        // The reading face, size, leading and measure come from the shared
        // `.tiptap` stylesheet (`--journal-size`, `--journal-leading`,
        // `--reading-width`); only the page floor and focus behaviour are
        // set here. Deliberately no `max-w-none`: it would override the
        // writer's reading width (SET-05).
        class: "tiptap min-h-[45vh] focus:outline-none",
        "aria-label": "Journal entry content",
      },
      // Paste handler for images
      handlePaste: (view, event) => {
        const items = Array.from(event.clipboardData?.items || []);
        const imageItem = items.find((item) => item.type.startsWith("image"));

        if (imageItem) {
          const file = imageItem.getAsFile();
          if (file) {
            uploadAndInsertImage(view.state, view.dispatch, file);
            return true; // Prevents default paste
          }
        }
        return false;
      },
      // Drop handler for files
      handleDrop: (view, event, slice, moved) => {
        if (
          !moved &&
          event.dataTransfer &&
          event.dataTransfer.files &&
          event.dataTransfer.files[0]
        ) {
          const file = event.dataTransfer.files[0];
          if (file.type.startsWith("image/")) {
            uploadAndInsertImage(view.state, view.dispatch, file);
            return true; // Prevents default drop
          }
        }
        return false;
      },
    },
    onCreate({ editor: createdEditor }) {
      editorRef.current = createdEditor;
      syncFocusDimming(
        createdEditor.view,
        focusModeRef.current && editableRef.current,
      );
      onChangeRef.current?.(getEditorSnapshot(createdEditor));
      onEditorReadyRef.current?.(createdEditor);
    },
    onUpdate() {
      applyFocusDimming();
      scheduleSnapshot();
    },
    onSelectionUpdate() {
      applyFocusDimming();
    },
    onBlur() {
      flushSnapshot();
    },
    immediatelyRender: false,
  });

  // Flip the EXISTING instance; no remount, no second renderer, no lost
  // scroll position. ProseMirror itself refuses edits while non-editable.
  // A destroyed editor (mid-navigation teardown) has no view to touch.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable !== editable) {
      editor.setEditable(editable);
    }
  }, [editor, editable]);

  // Upload logic (uses R2 upload API, falls back to base64)
  async function uploadAndInsertImage(state: any, dispatch: any, file: File) {
    if (!editor || !editableRef.current) return;

    const tempId = generateTempId();

    // 1. Insert temporary loading placeholder image
    editor
      .chain()
      .focus()
      .setImage({ src: "/uploading.png", alt: tempId })
      .run();

    // The fallback embeds the file we actually tried to upload (normally the
    // compressed WebP), never the untouched original.
    let uploadFile: File = file;

    try {
      // Compress the image before uploading (resizes to 1600px WebP at 80% quality)
      const { compressImage } = await import("@/lib/image-compressor");
      uploadFile = await compressImage(file);

      // 2. Try pre-signed URL upload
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
        throw new Error("Presigned URL failed");
      }

      const { presignedUrl, publicUrl } = await res.json();

      // 3. Upload binary file
      const upload = await fetch(presignedUrl, {
        method: "PUT",
        body: uploadFile,
        headers: { "Content-Type": uploadFile.type },
      });
      // A rejected PUT must not be treated as a successful upload.
      if (!upload.ok) throw new Error("Upload failed");

      // 4. Replace placeholder with R2 URL
      replacePlaceholder(tempId, publicUrl);
      toast.success("Image uploaded successfully");
    } catch {
      const fallback = decideInlineImageFallback({
        isClientEncrypted: isClientEncryptedRef.current,
        bytes: uploadFile.size,
      });
      if (!fallback.allowed) {
        // Too large to embed safely (especially once encrypted). Remove the
        // placeholder and say so; do not leave a silently retrying image.
        removePlaceholder(tempId);
        toast.error("Image could not be uploaded. Try a smaller photo.");
        return;
      }

      // Fallback: Convert to base64 locally so it still functions offline.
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
  }

  function replacePlaceholder(placeholderAlt: string, finalSrc: string) {
    if (!editor) return;
    const { doc } = editor.state;
    doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs.alt === placeholderAlt) {
        editor
          .chain()
          .focus()
          .setNodeSelection(pos)
          .deleteSelection()
          .setImage({ src: finalSrc })
          .run();
      }
    });
  }

  function removePlaceholder(placeholderAlt: string) {
    if (!editor) return;
    const { doc } = editor.state;
    doc.descendants((node, pos) => {
      if (node.type.name === "image" && node.attrs.alt === placeholderAlt) {
        editor.chain().focus().setNodeSelection(pos).deleteSelection().run();
      }
    });
  }

  if (!editor) return null;

  return (
    <div
      className="min-h-[45vh] max-w-none cursor-text bg-transparent"
      onClick={(e) => {
        if (editable && e.target === e.currentTarget && editor) {
          editor.chain().focus("end").run();
        }
      }}
    >
      <EditorContent editor={editor} />
      <UpgradeDialog
        open={storagePaywallOpen}
        onOpenChange={setStoragePaywallOpen}
        reason="storage"
      />
    </div>
  );
}

export default memo(TiptapEditor);
