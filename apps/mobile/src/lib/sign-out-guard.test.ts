import { describe, expect, it, vi } from 'vitest';

import type { MasterKey } from './crypto';
import { assertNoUnsyncedEdits } from './sign-out-guard';

const key = {} as MasterKey;
const queuedItem = { key: '2026-01-01', value: 'encrypted-ciphertext' };

describe('assertNoUnsyncedEdits', () => {
  it('allows sign-out when nothing is queued', async () => {
    const readQueue = vi.fn().mockResolvedValue([]);
    const flush = vi.fn();

    await expect(
      assertNoUnsyncedEdits({ readQueue, key, flush }),
    ).resolves.toBeUndefined();
    expect(flush).not.toHaveBeenCalled();
  });

  it('refuses to sign out while locked with pending edits', async () => {
    const readQueue = vi.fn().mockResolvedValue([queuedItem]);
    const flush = vi.fn();

    await expect(
      assertNoUnsyncedEdits({ readQueue, key: null, flush }),
    ).rejects.toThrow(/unlock your diary/i);
    // The queue must never be touched without the key.
    expect(flush).not.toHaveBeenCalled();
  });

  it('flushes first and allows sign-out once the queue drains', async () => {
    const readQueue = vi
      .fn()
      .mockResolvedValueOnce([queuedItem])
      .mockResolvedValueOnce([]);
    const flush = vi.fn().mockResolvedValue({ pushed: 1, failed: 0 });

    await expect(
      assertNoUnsyncedEdits({ readQueue, key, flush }),
    ).resolves.toBeUndefined();
    expect(flush).toHaveBeenCalledWith(key);
  });

  it('refuses sign-out when the edit still has not reached the cloud', async () => {
    // Offline / transient failure / unresolved conflict: the item survives.
    const readQueue = vi.fn().mockResolvedValue([queuedItem]);
    const flush = vi.fn().mockResolvedValue({ pushed: 0, failed: 1 });

    await expect(
      assertNoUnsyncedEdits({ readQueue, key, flush }),
    ).rejects.toThrow(/have not reached the cloud/i);
  });

  it('fails closed when the queue cannot be read', async () => {
    // An unreadable queue could hide an unsynced edit; refusing sign-out is
    // recoverable, silently clearing the cache is not.
    const readQueue = vi.fn().mockRejectedValue(new Error('sqlite busy'));
    const flush = vi.fn();

    await expect(
      assertNoUnsyncedEdits({ readQueue, key, flush }),
    ).rejects.toThrow(/sqlite busy/i);
  });
});
