/**
 * The wired load port the editor resolver runs against.
 *
 * Kept out of the shell so the component owns no service wiring: cache reads,
 * strict decryption, and the cold-device server fetch (which also seeds the
 * local cache) live here, next to the services they call.
 */

import { decryptText } from "@/lib/crypto-client";
import { getLocalDateString } from "@/lib/utils/date";

import { getEntryAction } from "../actions/entry-actions";
import { diaryCacheService } from "./diary-cache-service";
import type { EditorLoadPort, FetchEntryOutcome } from "./editor-load";

/** The one wired port: pure resolver + real cache/crypto implementations. */
export const editorLoadPort: EditorLoadPort = {
  // Explicit presence/error distinction: a corrupt local copy must NOT look
  // like a missing one, or autosave would overwrite the real entry.
  getLocalDocument: (docDate, key) =>
    diaryCacheService.readLocalDocument(docDate, key),
  decryptText: (value, key) => decryptText(value, key),
  onDecryptError: (scope, err) =>
    console.error(`Failed to decrypt initial ${scope}:`, err),
};

/**
 * The route-level port plus the cold-device on-demand fetch. Fetching also
 * writes the entry into the local cache so the next open paints from disk.
 * The fetch is only wired for encrypted accounts: legacy accounts already
 * receive their entry as route props.
 */
export function createEditorPort(isClientEncrypted: boolean): EditorLoadPort {
  if (!isClientEncrypted) return editorLoadPort;

  return {
    ...editorLoadPort,
    fetchEntry: async (fetchDate, key): Promise<FetchEntryOutcome> => {
      let res: Awaited<ReturnType<typeof getEntryAction>>;
      try {
        res = await getEntryAction(fetchDate, getLocalDateString());
      } catch (err) {
        // The action normally catches its own errors; a throw here means
        // the transport failed. That is NOT an empty day.
        return { status: "network_error", error: err };
      }

      if (!res.success) {
        if (res.error === "Unauthorized") {
          return { status: "unauthorized" };
        }
        return { status: "server_error", error: res.error };
      }

      // A confirmed absence is the ONLY empty-day signal.
      if (!res.data) return { status: "entry_not_found" };

      const entry = res.data;
      // Fire-and-forget cache write; a failure here must not block the
      // load (the editor decrypts the returned ciphertext directly).
      void diaryCacheService
        .ingestServerEntry(
          {
            date: entry.date,
            title: entry.title,
            contentHtml: entry.contentHtml,
            contentText: entry.contentText,
            contentJson: entry.contentJson as string,
            mood: entry.mood,
            wordCount: entry.wordCount,
            notebookId: entry.notebookId,
            createdAt: entry.createdAt,
            updatedAt: entry.updatedAt,
            // Carry the server revision so this device's next edit is
            // based on it (otherwise it could overwrite a newer edit).
            rev: entry.rev,
          },
          key,
        )
        .catch(() => {});

      return {
        status: "entry_found",
        entry: {
          title: entry.title,
          contentJson: entry.contentJson,
          mood: entry.mood,
          notebookId: entry.notebookId,
        },
      };
    },
  };
}
