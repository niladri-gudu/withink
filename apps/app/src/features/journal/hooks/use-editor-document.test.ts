import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as EditorLoadModule from "../services/editor-load";
import type { EditorLoadPort } from "../services/editor-load";
import {
  useEditorDocument,
  type MountedEditor,
  type UseEditorDocumentOptions,
} from "./use-editor-document";

const { loadEditorContentMock } = vi.hoisted(() => ({
  loadEditorContentMock: vi.fn(),
}));

vi.mock("../services/editor-load", async (importOriginal) => {
  const actual = await importOriginal<typeof EditorLoadModule>();
  return { ...actual, loadEditorContent: loadEditorContentMock };
});

const DOC_A = { type: "doc", content: [{ type: "paragraph" }] };
const DOC_B = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }],
};
const DOC_C = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "C" }] }],
};

const port = {} as EditorLoadPort;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function existing(json: unknown, title = "Stored title") {
  return {
    kind: "success_existing_entry" as const,
    commitTitle: title,
    mood: null,
    notebookId: null,
    contentJson: json,
    editorSeed: { html: "", text: "", json },
  };
}

function emptyEntry() {
  return {
    kind: "success_empty_entry" as const,
    commitTitle: "",
    mood: null,
    notebookId: null,
    contentJson: DOC_A,
    editorSeed: { html: "", text: "", json: DOC_A },
  };
}

function makeEditor(initial: unknown) {
  let current = initial;
  const editor: MountedEditor & {
    commands: MountedEditor["commands"] & {
      setContent: ReturnType<typeof vi.fn>;
    };
  } = {
    getJSON: () => current,
    getHTML: () => "",
    getText: () => "",
    isDestroyed: false,
    isActive: () => false,
    on: vi.fn(),
    commands: {
      setContent: vi.fn((next: unknown) => {
        current = next;
      }),
      blur: vi.fn(),
      focus: vi.fn(),
    },
    state: { selection: { from: 1, to: 1 } },
  };
  return {
    editor,
    setDocument: (next: unknown) => {
      current = next;
    },
  };
}

function baseOptions(
  overrides: Partial<UseEditorDocumentOptions> = {},
): UseEditorDocumentOptions {
  return {
    date: "2026-01-01",
    initialTitle: "",
    initialContent: "",
    initialMood: null,
    initialNotebookId: null,
    isClientEncrypted: false,
    masterKey: null,
    seeded: true,
    port,
    notebookId: null,
    setNotebookId: vi.fn(),
    ...overrides,
  };
}

describe("useEditorDocument", () => {
  beforeEach(() => {
    loadEditorContentMock.mockReset();
  });

  it("commits a definitive resolution and reports it writable once mounted", async () => {
    const load = deferred<ReturnType<typeof existing>>();
    loadEditorContentMock.mockReturnValue(load.promise);

    const { result } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    expect(result.current.isUnlocked).toBe(false);
    expect(result.current.canSafelySave).toBe(false);

    await act(async () => load.resolve(existing(DOC_A)));

    expect(result.current.isUnlocked).toBe(true);
    expect(result.current.loadResolved).toBe(true);
    expect(result.current.title).toBe("Stored title");
    // Not writable until the editor reports readiness.
    expect(result.current.canSafelySave).toBe(false);

    act(() => result.current.handleEditorReady(makeEditor(DOC_A).editor));

    expect(result.current.editorReady).toBe(true);
    expect(result.current.canSafelySave).toBe(true);
  });

  it("ignores a resolution from a superseded attempt (E5)", async () => {
    const first = deferred<ReturnType<typeof existing>>();
    const second = deferred<ReturnType<typeof existing>>();
    loadEditorContentMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    act(() => result.current.retryLoad());
    expect(loadEditorContentMock).toHaveBeenCalledTimes(2);

    // The superseded attempt resolves late and must not commit.
    await act(async () => first.resolve(existing(DOC_A, "Stale")));
    expect(result.current.isUnlocked).toBe(false);
    expect(result.current.title).toBe("");

    await act(async () => second.resolve(existing(DOC_B, "Current")));
    expect(result.current.isUnlocked).toBe(true);
    expect(result.current.title).toBe("Current");
  });

  it("surfaces a failure and recovers through retry (E9)", async () => {
    const failed = deferred<unknown>();
    const recovered = deferred<ReturnType<typeof existing>>();
    loadEditorContentMock
      .mockReturnValueOnce(failed.promise)
      .mockReturnValueOnce(recovered.promise);

    const { result } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () =>
      failed.resolve({ kind: "decryption_error", scope: "cache" }),
    );

    expect(result.current.loadFailure?.kind).toBe("decryption_error");
    expect(result.current.isUnlocked).toBe(false);
    expect(result.current.canSafelySave).toBe(false);

    act(() => result.current.retryLoad());
    expect(result.current.loadFailure).toBeNull();

    await act(async () => recovered.resolve(existing(DOC_B)));
    expect(result.current.loadFailure).toBeNull();
    expect(result.current.isUnlocked).toBe(true);
  });

  it("repaints an untouched mounted editor and never an edited one", async () => {
    loadEditorContentMock.mockReturnValueOnce(Promise.resolve(existing(DOC_A)));
    const { result, rerender } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () => {});
    const mounted = makeEditor(DOC_A);
    act(() => result.current.handleEditorReady(mounted.editor));

    // Untouched: the newer resolution repaints the body.
    loadEditorContentMock.mockReturnValueOnce(Promise.resolve(existing(DOC_B)));
    rerender(baseOptions({ initialTitle: "refresh-1" }));
    await act(async () => {});

    expect(mounted.editor.commands.setContent).toHaveBeenCalledTimes(1);
    expect(mounted.editor.commands.setContent).toHaveBeenCalledWith(DOC_B);

    // The writer edits the page; a later resolution must not overwrite it.
    mounted.setDocument(DOC_C);
    loadEditorContentMock.mockReturnValueOnce(
      Promise.resolve(existing({ type: "doc", content: [] }, "Remote")),
    );
    rerender(baseOptions({ initialTitle: "refresh-2" }));
    await act(async () => {});

    expect(mounted.editor.commands.setContent).toHaveBeenCalledTimes(1);
    expect(mounted.editor.getJSON()).toBe(DOC_C);
  });

  it("does not overwrite a title the writer already typed (E5)", async () => {
    loadEditorContentMock.mockReturnValueOnce(
      Promise.resolve(existing(DOC_A, "Stored")),
    );
    const { result, rerender } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () => {});
    const mounted = makeEditor(DOC_A);
    act(() => result.current.handleEditorReady(mounted.editor));
    expect(result.current.title).toBe("Stored");

    act(() => result.current.setTitle("Mine"));

    loadEditorContentMock.mockReturnValueOnce(
      Promise.resolve(existing(DOC_B, "Remote")),
    );
    rerender(baseOptions({ initialTitle: "refresh" }));
    await act(async () => {});

    expect(result.current.title).toBe("Mine");
    // The untouched body still follows the newer resolution.
    expect(mounted.editor.commands.setContent).toHaveBeenCalledWith(DOC_B);
  });

  it("treats a confirmed-empty day as writable", async () => {
    loadEditorContentMock.mockReturnValueOnce(Promise.resolve(emptyEntry()));
    const { result } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () => {});
    act(() => result.current.handleEditorReady(makeEditor(DOC_A).editor));

    expect(result.current.isUnlocked).toBe(true);
    expect(result.current.canSafelySave).toBe(true);
  });

  it("never reports writable for a failed load", async () => {
    loadEditorContentMock.mockReturnValueOnce(
      Promise.resolve({ kind: "fetch_error", reason: "network_error" }),
    );
    const { result } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () => {});

    expect(result.current.loadFailure?.kind).toBe("fetch_error");
    expect(result.current.canSafelySave).toBe(false);
  });

  it("never exposes the previous date's mounted editor after navigation", async () => {
    loadEditorContentMock.mockReturnValueOnce(Promise.resolve(existing(DOC_A)));
    const { result, rerender } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      { initialProps: baseOptions() },
    );

    await act(async () => {});
    const mounted = makeEditor(DOC_A);
    act(() => result.current.handleEditorReady(mounted.editor));
    expect(result.current.editorInstance).toBe(mounted.editor);

    // Navigating re-keys the route; until the new date resolves, the shell
    // must not hand a destroyed TipTap instance to the toolbar (reading
    // `.commands` on one throws).
    loadEditorContentMock.mockReturnValueOnce(new Promise(() => {}));
    rerender(baseOptions({ date: "2026-01-02" }));

    expect(result.current.editorInstance).toBeNull();
    expect(result.current.editorReady).toBe(false);
    expect(result.current.isUnlocked).toBe(false);
  });

  it("keeps resolved content visible and unwritable after the key is gone (E3)", async () => {
    const key = {} as CryptoKey;
    loadEditorContentMock.mockReturnValueOnce(Promise.resolve(existing(DOC_A)));
    const { result, rerender } = renderHook(
      (props: UseEditorDocumentOptions) => useEditorDocument(props),
      {
        initialProps: baseOptions({
          isClientEncrypted: true,
          masterKey: key,
        }),
      },
    );

    await act(async () => {});
    act(() => result.current.handleEditorReady(makeEditor(DOC_A).editor));
    expect(result.current.isUnlocked).toBe(true);
    expect(result.current.canSafelySave).toBe(true);

    // Lock: the key leaves memory and a re-resolution fails. The visible
    // entry must survive, and the write path must close.
    loadEditorContentMock.mockReturnValueOnce(
      Promise.resolve({ kind: "fetch_error", reason: "network_error" }),
    );
    rerender(
      baseOptions({
        isClientEncrypted: true,
        masterKey: null,
        initialTitle: "locked",
      }),
    );
    await act(async () => {});

    expect(result.current.isUnlocked).toBe(true);
    expect(result.current.loadFailure).toBeNull();
    expect(result.current.canSafelySave).toBe(false);
  });
});
