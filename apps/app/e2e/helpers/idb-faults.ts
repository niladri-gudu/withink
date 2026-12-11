import type { Page } from "@playwright/test";

/**
 * Browser-level IndexedDB fault injection.
 *
 * Unlike the fake-indexeddb unit tests, this patches the real browser's
 * `IDBFactory` / `IDBObjectStore` prototypes before any app script runs, so
 * the failure travels through the actual IndexedDB API and the app's real
 * error paths. The harness is opt-in per page and can be disabled live
 * (`window.__idbFaults.enabled = false`) to verify recovery.
 *
 * The patch records destructive calls (`delete` / `clear`) so a test can
 * prove a failed read never triggered cleanup.
 */

export interface IdbFaultOptions {
  /** Fail `indexedDB.open` for every call while enabled. */
  failOpen?: boolean;
  /** Throw from read methods (`get`, `getAll`, `getAllKeys`, `openCursor`). */
  readStores?: string[];
  /** Throw from `put`/`add`, failing the write before it is queued. */
  writeStores?: string[];
  /** Delegate the write, then abort its transaction. */
  abortWriteStores?: string[];
}

export interface IdbFaultState extends IdbFaultOptions {
  enabled: boolean;
  /** Object stores whose `delete`/`clear` ran while the harness was active. */
  deletes: string[];
}

/** Installs the harness; `enabled` can be toggled from the test afterwards. */
export async function installIdbFaults(
  page: Page,
  options: IdbFaultOptions,
  enabled = true,
): Promise<void> {
  await page.addInitScript(
    (config: IdbFaultOptions & { enabled: boolean }) => {
      const state: IdbFaultState = {
        ...config,
        readStores: config.readStores ?? [],
        writeStores: config.writeStores ?? [],
        abortWriteStores: config.abortWriteStores ?? [],
        deletes: [],
      };
      (window as unknown as { __idbFaults: IdbFaultState }).__idbFaults = state;

      function injectedError(message: string): DOMException {
        return new DOMException(message, "UnknownError");
      }

      const factoryProto = IDBFactory.prototype as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      const originalOpen = factoryProto.open!;
      factoryProto.open = function (
        this: IDBFactory,
        ...args: unknown[]
      ): IDBOpenDBRequest {
        if (state.enabled && state.failOpen) {
          const request = {
            error: injectedError("Injected IndexedDB open failure"),
            result: undefined as unknown as IDBDatabase,
            onerror: null as null | (() => void),
            onsuccess: null as null | (() => void),
            onupgradeneeded: null as null | (() => void),
          };
          queueMicrotask(() => request.onerror?.());
          return request as unknown as IDBOpenDBRequest;
        }
        return originalOpen.apply(this, args) as IDBOpenDBRequest;
      };

      function failsRead(store: string): boolean {
        return state.enabled && (state.readStores ?? []).includes(store);
      }
      function failsWrite(store: string): boolean {
        return state.enabled && (state.writeStores ?? []).includes(store);
      }
      function abortsWrite(store: string): boolean {
        return state.enabled && (state.abortWriteStores ?? []).includes(store);
      }

      const storeProto = IDBObjectStore.prototype as unknown as Record<
        string,
        (...args: unknown[]) => unknown
      >;

      for (const method of ["get", "getAll", "getAllKeys", "openCursor"]) {
        const original = storeProto[method];
        if (!original) continue;
        storeProto[method] = function (
          this: IDBObjectStore,
          ...args: unknown[]
        ): unknown {
          if (failsRead(this.name)) {
            throw injectedError(`Injected ${method} failure on ${this.name}`);
          }
          return original.apply(this, args);
        };
      }

      for (const method of ["put", "add"]) {
        const original = storeProto[method];
        if (!original) continue;
        storeProto[method] = function (
          this: IDBObjectStore,
          ...args: unknown[]
        ): unknown {
          if (failsWrite(this.name)) {
            throw injectedError(`Injected ${method} failure on ${this.name}`);
          }
          const request = original.apply(this, args);
          if (abortsWrite(this.name)) {
            try {
              this.transaction.abort();
            } catch {
              // Transaction may already have finished; the request still
              // reflects the injected outcome.
            }
          }
          return request;
        };
      }

      const originalDelete = storeProto.delete!;
      storeProto.delete = function (
        this: IDBObjectStore,
        ...args: unknown[]
      ): unknown {
        state.deletes.push(this.name);
        return originalDelete.apply(this, args);
      };

      const originalClear = storeProto.clear!;
      storeProto.clear = function (
        this: IDBObjectStore,
        ...args: unknown[]
      ): unknown {
        state.deletes.push(`${this.name}:clear`);
        return originalClear.apply(this, args);
      };
    },
    { ...options, enabled },
  );
}

/** Flips the harness off (or on) without reloading the page. */
export async function setIdbFaultsEnabled(
  page: Page,
  enabled: boolean,
): Promise<void> {
  await page.evaluate((value) => {
    const state = (window as unknown as { __idbFaults?: { enabled: boolean } })
      .__idbFaults;
    if (state) state.enabled = value;
  }, enabled);
}

/** Destructive calls observed since the harness was installed. */
export async function readIdbFaultDeletes(page: Page): Promise<string[]> {
  return await page.evaluate(() => {
    const state = (window as unknown as { __idbFaults?: { deletes: string[] } })
      .__idbFaults;
    return state?.deletes ?? [];
  });
}
