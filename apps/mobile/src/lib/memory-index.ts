import type { MemoryInstrument } from "@withink/core/memory";

import type { MasterKey } from "./crypto";
import { diaryCache } from "./diary-cache";
import { mobileLocalStore } from "./local-store";
import { createMobileMemoryInstrument } from "./memory-index-core";

/**
 * One Memory Instrument per unlock.
 *
 * Bound to the exact key object handed out by unlock, so a second unlock and
 * an account switch cannot reuse the previous key's index. `release()` is
 * called from the diary provider on lock and sign-out: `dispose()` drops the
 * decrypted corpus and refuses any in-flight flush, so a locked account can
 * never overwrite the next account's stored index.
 */

let instrument: MemoryInstrument<MasterKey> | null = null;
let boundKey: MasterKey | null = null;

export function mobileMemoryInstrument(
  key: MasterKey,
): MemoryInstrument<MasterKey> {
  if (!instrument || boundKey !== key) {
    instrument?.dispose();
    boundKey = key;
    instrument = createMobileMemoryInstrument({
      store: mobileLocalStore,
      key,
      loadTimeline: (activeKey) => diaryCache.getLocalTimeline(activeKey),
    });
  }
  return instrument;
}

/** Called on lock/sign-out/account switch. Idempotent. */
export function releaseMobileMemoryInstrument(): void {
  instrument?.dispose();
  instrument = null;
  boundKey = null;
}
