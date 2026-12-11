import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_EDITOR_DOCUMENT,
  isWritableLoadOutcome,
  loadEditorContent,
  type CachedDocSnapshot,
  type EditorLoadFacts,
  type EditorLoadPort,
  type FetchEntryOutcome,
  type LocalDocumentOutcome,
} from "./editor-load";

const DUMMY_KEY = { algorithm: "AES-GCM", usages: [] } as unknown as CryptoKey;

// Real shape: 12-byte IV (24 hex) + ciphertext/tag hex.
const CIPHER_TITLE = `00112233445566778899aabb:${"ab".repeat(32)}`;
const CIPHER_CONTENT = `00112233445566778899aacc:${"cd".repeat(32)}`;
const DECRYPTED_JSON = '{"type":"doc","content":[{"type":"paragraph"}]}';

/** Master-key-present ZK facts (the "all green" baseline for decrypt paths). */
function makeFacts(overrides: Partial<EditorLoadFacts> = {}): EditorLoadFacts {
  return {
    seeded: true,
    isClientEncrypted: true,
    masterKey: DUMMY_KEY,
    date: "2026-08-27",
    initialTitle: CIPHER_TITLE,
    initialContent: CIPHER_CONTENT,
    initialNotebookId: null,
    ...overrides,
  };
}

/** Decrypts the title cipher deterministically; other payloads to the doc JSON. */
function makePort(
  overrides: Partial<EditorLoadPort> = {},
  local: LocalDocumentOutcome = { status: "missing" },
): EditorLoadPort {
  return {
    getLocalDocument: vi.fn().mockResolvedValue(local),
    decryptText: vi
      .fn()
      .mockImplementation(async (value: string) =>
        value === CIPHER_TITLE ? "Unlocked Title" : DECRYPTED_JSON,
      ),
    onDecryptError: vi.fn(),
    ...overrides,
  };
}

const found = (doc: CachedDocSnapshot): LocalDocumentOutcome => ({
  status: "found",
  doc,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loadEditorContent gating windows", () => {
  it("reports loading while seeding has not landed", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(makeFacts({ seeded: false }), port);
    expect(outcome).toEqual({ kind: "loading" });
    expect(port.getLocalDocument).not.toHaveBeenCalled();
    expect(port.decryptText).not.toHaveBeenCalled();
  });

  it("reports loading while a ZK account lacks the in-memory master key", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({ masterKey: null }),
      port,
    );
    expect(outcome).toEqual({ kind: "loading" });
    expect(port.getLocalDocument).not.toHaveBeenCalled();
  });
});

describe("loadEditorContent legacy accounts", () => {
  it("resolves plaintext props as an existing entry", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({
        isClientEncrypted: false,
        initialTitle: "Plain",
        initialContent: "body",
      }),
      port,
    );
    expect(outcome).toMatchObject({
      kind: "success_existing_entry",
      commitTitle: "Plain",
      contentJson: "body",
    });
  });

  it("resolves empty plaintext props as a confirmed empty entry", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({
        isClientEncrypted: false,
        initialTitle: "",
        initialContent: "",
      }),
      port,
    );
    expect(outcome).toMatchObject({
      kind: "success_empty_entry",
      commitTitle: "",
      contentJson: EMPTY_EDITOR_DOCUMENT,
    });
  });

  it("passes a real structured document through by identity", async () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "hello" }] },
      ],
    };
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({
        isClientEncrypted: false,
        initialTitle: "T",
        initialContent: doc,
      }),
      port,
    );
    expect(outcome).toMatchObject({ contentJson: doc });
    if (isWritableLoadOutcome(outcome)) {
      expect(outcome.editorSeed.json).toBe(doc);
    }
  });

  it("normalizes a content-less doc node to the canonical empty document", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({
        isClientEncrypted: false,
        initialTitle: "T",
        initialContent: { type: "doc", content: [] },
      }),
      port,
    );
    expect(outcome).toMatchObject({ contentJson: EMPTY_EDITOR_DOCUMENT });
  });
});

describe("loadEditorContent zero-knowledge cache", () => {
  const cachedDoc: CachedDocSnapshot = {
    date: "2026-08-27",
    title: "Cached Title",
    mood: 4,
    contentHtml: "<p>cached</p>",
    contentText: "cached",
    contentJson: { type: "doc", content: [{ type: "paragraph" }] },
    notebookId: "nb-cache",
  };

  it("prefers a decryptable local copy over server props", async () => {
    const port = makePort(undefined, found(cachedDoc));
    const outcome = await loadEditorContent(
      makeFacts({ initialNotebookId: "nb-server" }),
      port,
    );
    expect(outcome).toMatchObject({
      kind: "success_existing_entry",
      commitTitle: "Cached Title",
      mood: 4,
      notebookId: "nb-cache",
      editorSeed: {
        html: "<p>cached</p>",
        text: "cached",
        json: cachedDoc.contentJson,
      },
    });
  });

  it("treats an empty cached document plus no title as a confirmed empty entry", async () => {
    const port = makePort(
      undefined,
      found({ ...cachedDoc, title: "", contentJson: {}, mood: null }),
    );
    const outcome = await loadEditorContent(makeFacts(), port);
    expect(outcome).toMatchObject({
      kind: "success_empty_entry",
      contentJson: EMPTY_EDITOR_DOCUMENT,
    });
  });

  // THE data-loss guard: a present-but-undecryptable cache copy must NOT be
  // treated as a cache miss, and must NOT fall through to a blank page.
  it("returns decryption_error when the cached copy cannot be decrypted", async () => {
    const fetchEntry = vi.fn();
    const outcome = await loadEditorContent(
      makeFacts(),
      makePort(
        { fetchEntry },
        { status: "error", error: new Error("bad tag") },
      ),
    );
    expect(outcome).toMatchObject({ kind: "decryption_error", scope: "cache" });
    expect(fetchEntry).not.toHaveBeenCalled();
  });
});

describe("loadEditorContent cold-device fetch outcomes", () => {
  const emptyProps = { initialTitle: "", initialContent: "" };
  const fetched: FetchEntryOutcome = {
    status: "entry_found",
    entry: {
      title: CIPHER_TITLE,
      contentJson: CIPHER_CONTENT,
      mood: 3,
      notebookId: "nb-fetched",
    },
  };

  it("fetches and decrypts when the cache and props are both empty", async () => {
    const fetchEntry = vi.fn().mockResolvedValue(fetched);
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(fetchEntry).toHaveBeenCalledWith("2026-08-27", DUMMY_KEY);
    expect(outcome).toMatchObject({
      kind: "success_existing_entry",
      commitTitle: "Unlocked Title",
      mood: 3,
      notebookId: "nb-fetched",
      contentJson: JSON.parse(DECRYPTED_JSON),
    });
  });

  it("creates an empty entry ONLY for a confirmed entry_not_found", async () => {
    const fetchEntry = vi.fn().mockResolvedValue({ status: "entry_not_found" });
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(outcome).toMatchObject({
      kind: "success_empty_entry",
      commitTitle: "",
      contentJson: EMPTY_EDITOR_DOCUMENT,
    });
  });

  it("maps a network error to fetch_error, never an empty entry", async () => {
    const fetchEntry = vi
      .fn()
      .mockResolvedValue({
        status: "network_error",
        error: new Error("offline"),
      });
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(outcome).toMatchObject({
      kind: "fetch_error",
      reason: "network_error",
    });
  });

  it("maps unauthorized to fetch_error(unauthorized)", async () => {
    const fetchEntry = vi.fn().mockResolvedValue({ status: "unauthorized" });
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(outcome).toMatchObject({
      kind: "fetch_error",
      reason: "unauthorized",
    });
  });

  it("maps locked to the locked outcome", async () => {
    const fetchEntry = vi.fn().mockResolvedValue({ status: "locked" });
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(outcome).toEqual({ kind: "locked" });
  });

  it("maps a server error to fetch_error(server_error)", async () => {
    const fetchEntry = vi
      .fn()
      .mockResolvedValue({ status: "server_error", error: "boom" });
    const outcome = await loadEditorContent(
      makeFacts(emptyProps),
      makePort({ fetchEntry }),
    );
    expect(outcome).toMatchObject({
      kind: "fetch_error",
      reason: "server_error",
    });
  });

  it("treats empty props with no fetch port as a confirmed empty entry", async () => {
    const outcome = await loadEditorContent(makeFacts(emptyProps), makePort());
    expect(outcome).toMatchObject({ kind: "success_empty_entry" });
  });

  it("does not fetch when server props already carry the entry", async () => {
    const fetchEntry = vi.fn();
    await loadEditorContent(makeFacts(), makePort({ fetchEntry }));
    expect(fetchEntry).not.toHaveBeenCalled();
  });
});

describe("loadEditorContent cache-first invariant", () => {
  const cachedDoc: CachedDocSnapshot = {
    date: "2026-08-27",
    title: "Cached title",
    mood: 1,
    contentHtml: "<p>cached</p>",
    contentText: "cached",
    contentJson: { type: "doc", content: [{ type: "paragraph" }] },
    notebookId: "nb-cached",
  };

  it("never consults the server fetch when a readable local copy exists", async () => {
    // The resolver reads IndexedDB once per resolution; if a background pull
    // recreates the document copy between that read and a remount, the new
    // mount must paint the cache DIRECTLY. Falling through to a (failing)
    // server fetch here is how an existing entry ended up on the error page.
    const fetchEntry = vi.fn().mockResolvedValue({
      status: "network_error",
      error: new Error("aborted"),
    });
    const outcome = await loadEditorContent(
      makeFacts({ initialTitle: "", initialContent: "" }),
      makePort({ fetchEntry }, found(cachedDoc)),
    );
    expect(fetchEntry).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: "success_existing_entry",
      commitTitle: "Cached title",
      notebookId: "nb-cached",
    });
    expect(
      isWritableLoadOutcome(outcome) && outcome.kind === "success_existing_entry",
    ).toBe(true);
  });

  it("never drops a dropped-document date to the blank path when a fetch fails", async () => {
    // Local copy missing (evicted / deleted) and the cold-device fetch is
    // blocked: the ONLY safe outcome is a fetch error with no writable editor.
    const fetchEntry = vi.fn().mockResolvedValue({
      status: "network_error",
      error: new Error("aborted"),
    });
    const outcome = await loadEditorContent(
      makeFacts({ initialTitle: "", initialContent: "" }),
      makePort({ fetchEntry }, { status: "missing" }),
    );
    expect(fetchEntry).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      kind: "fetch_error",
      reason: "network_error",
      error: expect.any(Error),
    });
    expect(isWritableLoadOutcome(outcome)).toBe(false);
  });
});

describe("loadEditorContent strict decryption", () => {
  it("returns decryption_error when content decryption fails (no blank doc)", async () => {
    let calls = 0;
    const port = makePort({
      decryptText: vi.fn().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) return "Unlocked Title"; // title succeeds
        throw new Error("corrupt");
      }),
    });
    const outcome = await loadEditorContent(makeFacts(), port);

    expect(outcome).toMatchObject({
      kind: "decryption_error",
      scope: "content",
    });
    expect(isWritableLoadOutcome(outcome)).toBe(false);
    expect(port.onDecryptError).toHaveBeenCalledWith(
      "content",
      expect.any(Error),
    );
  });

  it("returns decryption_error when title decryption fails", async () => {
    const port = makePort({
      decryptText: vi.fn().mockRejectedValue(new Error("bad tag")),
    });
    const outcome = await loadEditorContent(makeFacts(), port);
    expect(outcome).toMatchObject({
      kind: "decryption_error",
      scope: "title",
    });
    expect(isWritableLoadOutcome(outcome)).toBe(false);
  });

  it("returns invalid_content when authenticated JSON is not a document", async () => {
    let calls = 0;
    const port = makePort({
      decryptText: vi.fn().mockImplementation(async () => {
        calls += 1;
        return calls === 1 ? "Unlocked Title" : "not-json";
      }),
    });
    const outcome = await loadEditorContent(makeFacts(), port);
    expect(outcome).toMatchObject({
      kind: "invalid_content",
      scope: "server",
    });
    expect(isWritableLoadOutcome(outcome)).toBe(false);
  });

  it("treats non-cipher strings as passthrough plaintext", async () => {
    const port = makePort();
    const outcome = await loadEditorContent(
      makeFacts({
        initialTitle: "Plain Title",
        initialContent: "not-a-payload",
      }),
      port,
    );
    expect(port.decryptText).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: "success_existing_entry",
      commitTitle: "Plain Title",
      contentJson: "not-a-payload",
    });
  });

  it("normalizes an authenticated empty document into a valid ProseMirror doc", async () => {
    let calls = 0;
    const port = makePort({
      decryptText: vi.fn().mockImplementation(async () => {
        calls += 1;
        return calls === 1 ? "" : "{}";
      }),
    });
    const outcome = await loadEditorContent(makeFacts(), port);
    expect(outcome).toMatchObject({
      kind: "success_empty_entry",
      contentJson: EMPTY_EDITOR_DOCUMENT,
      editorSeed: { json: EMPTY_EDITOR_DOCUMENT },
    });
  });
});

describe("isWritableLoadOutcome", () => {
  it("is true only for the two success kinds", () => {
    expect(
      isWritableLoadOutcome({ kind: "success_empty_entry", ...emptyOutcome() }),
    ).toBe(true);
    expect(
      isWritableLoadOutcome({
        kind: "success_existing_entry",
        ...emptyOutcome(),
      }),
    ).toBe(true);
    expect(isWritableLoadOutcome({ kind: "loading" })).toBe(false);
    expect(isWritableLoadOutcome({ kind: "locked" })).toBe(false);
    expect(
      isWritableLoadOutcome({
        kind: "decryption_error",
        scope: "content",
      }),
    ).toBe(false);
  });
});

function emptyOutcome() {
  return {
    commitTitle: "",
    mood: null,
    notebookId: null,
    contentJson: EMPTY_EDITOR_DOCUMENT,
    editorSeed: { html: "", text: "", json: EMPTY_EDITOR_DOCUMENT },
  };
}
