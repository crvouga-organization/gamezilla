import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import type { ObjectStore } from '@platform/object-store-shared/interface';

export const AUDIO_BATCH = 32;

export function nextTurn(
  timers: Timers | undefined,
  signal: AbortSignal
): Promise<void> {
  if (!timers) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const handle = timers.setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, 0);
    const cancel = () => {
      timers.clearTimeout(handle);
      resolve();
    };
    signal.addEventListener('abort', cancel, { once: true });
  });
}

// Keep the logical LRU bound synchronous. Physical deletes can take many
// filesystem operations and must never race a replacement of the same key.
export class AudioRemovals {
  private readonly pending = new Set<string>();
  private readonly active = new Map<string, Promise<void>>();
  private draining: Promise<void> | undefined;

  constructor(
    private readonly store: ObjectStore,
    private readonly timers: Timers | undefined,
    private readonly signal: AbortSignal
  ) {}

  has(key: string): boolean {
    return this.pending.has(key) || this.active.has(key);
  }

  replace(key: string): Promise<void> | undefined {
    this.pending.delete(key);
    return this.active.get(key);
  }

  enqueue(key: string): void {
    assert.nonEmptyString(key, 'audio removal needs a key');
    if (this.signal.aborted) return;
    this.pending.add(key);
    this.draining ??= this.drain();
  }

  settled(): Promise<void> | undefined {
    return this.draining;
  }

  private async drain(): Promise<void> {
    // Set iterators include keys added while the previous batch awaited I/O.
    for (const first of this.pending) {
      await nextTurn(this.timers, this.signal);
      if (this.signal.aborted) break;
      if (!this.pending.has(first)) continue;
      await this.remove(this.takeBatch());
    }
    if (this.signal.aborted) this.pending.clear();
    assert.equals(this.active.size, 0, 'audio deletions must have settled');
    this.draining = undefined;
  }

  private takeBatch(): string[] {
    const batch: string[] = [];
    for (const key of this.pending) {
      this.pending.delete(key);
      batch.push(key);
      if (batch.length === AUDIO_BATCH) break;
    }
    return batch;
  }

  private async remove(batch: readonly string[]): Promise<void> {
    assert.ok(
      batch.length <= AUDIO_BATCH,
      'audio removal batch must be bounded'
    );
    const task = Promise.resolve()
      .then(() => this.store.deleteMany(batch))
      .catch(() => undefined);
    for (const key of batch) this.active.set(key, task);
    await task;
    for (const key of batch) this.active.delete(key);
  }
}
