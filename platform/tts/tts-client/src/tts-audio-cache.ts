import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { objectSize } from '@platform/object-store-shared/helpers';
import type { ObjectStore } from '@platform/object-store-shared/interface';

import { AUDIO_BATCH, AudioRemovals, nextTurn } from './audio-maintenance';

export type TtsAudioCacheLimits = {
  readonly maxEntries: number;
  readonly maxBytes: number;
};

export const TTS_AUDIO_CACHE_LIMITS: TtsAudioCacheLimits = {
  maxEntries: 2048,
  maxBytes: 96 * 1024 * 1024,
};

export const TTS_AUDIO_INDEX_KEY = 'index.json';
export const TTS_AUDIO_KEYS_KEY = 'keys.json';
const MAX_INDEX_WRITES = 64;
const INDEX_DELAY_MS = 100;
const RESERVED_KEYS: ReadonlySet<string> = new Set([
  TTS_AUDIO_INDEX_KEY,
  TTS_AUDIO_KEYS_KEY,
]);

type IndexEntry = readonly [key: string, bytes: number];

function isIndexEntry(value: unknown): value is IndexEntry {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    typeof value[0] === 'string' &&
    value[0].length > 0 &&
    value[0] !== TTS_AUDIO_INDEX_KEY &&
    typeof value[1] === 'number' &&
    Number.isSafeInteger(value[1]) &&
    value[1] > 0
  );
}

function parseIndex(text: string): readonly IndexEntry[] | null {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) && value.every(isIndexEntry) ? value : null;
  } catch {
    return null;
  }
}

export class TtsAudioCache {
  private readonly entries = new Map<string, number>();
  private readonly writing = new Set<string>();
  private readonly lifetime = new AbortController();
  private readonly removals: AudioRemovals;
  private cancelIndex: (() => void) | undefined;
  private lastIndex: string | undefined;
  private totalBytes = 0;
  private loaded: Promise<void> | undefined;
  private persisting: Promise<void> | undefined;
  private sweeping: Promise<void> | undefined;
  private dirty = false;
  private queued = false;

  constructor(
    readonly store: ObjectStore,
    private readonly limits: TtsAudioCacheLimits = TTS_AUDIO_CACHE_LIMITS,
    private readonly timers?: Timers
  ) {
    assert.nonNegativeInteger(
      limits.maxEntries,
      'cache entry limit must be non-negative'
    );
    assert.nonNegativeInteger(
      limits.maxBytes,
      'cache byte limit must be non-negative'
    );
    this.removals = new AudioRemovals(store, timers, this.lifetime.signal);
  }

  dispose(): void {
    this.lifetime.abort();
    this.flush();
  }

  private unavailable(key: string): boolean {
    return this.lifetime.signal.aborted || this.removals.has(key);
  }

  async contains(key: string): Promise<boolean> {
    const bytes = await this.intactSize(key);
    if (bytes === null) return false;
    this.remember(key, bytes);
    return true;
  }

  async intact(key: string): Promise<boolean> {
    return (await this.intactSize(key)) !== null;
  }

  async saved(): Promise<ReadonlySet<string>> {
    await this.load();
    await this.startSweep(true);
    return new Set(this.entries.keys());
  }

  touch(keys: Iterable<string>): void {
    for (const key of keys) {
      const bytes = this.entries.get(key);
      if (bytes !== undefined) this.place(key, bytes);
    }
    this.persist();
  }

  private async intactSize(key: string): Promise<number | null> {
    await this.load();
    if (this.unavailable(key)) return null;
    const bytes = await objectSize(this.store, key);
    if (this.unavailable(key)) return null;
    const size = this.entries.get(key);
    if (
      bytes === null ||
      bytes <= 0 ||
      (size !== undefined && bytes !== size)
    ) {
      this.forget(key);
      if (bytes !== null && !this.writing.has(key))
        await this.store.delete(key);
      return null;
    }
    return bytes;
  }

  async write(key: string, bytes: Uint8Array, contentType: string) {
    await this.load();
    this.writing.add(key);
    try {
      await this.removals.replace(key);
      if (this.lifetime.signal.aborted) return;
      await this.store.put(key, bytes, contentType);
    } finally {
      this.writing.delete(key);
    }
    if (!this.lifetime.signal.aborted) this.remember(key, bytes.byteLength);
  }

  forget(key: string): void {
    assert.nonEmptyString(key, 'cache key must be non-empty');
    const bytes = this.entries.get(key);
    if (bytes === undefined) return;
    this.entries.delete(key);
    this.totalBytes -= bytes;
    assert.nonNegativeInteger(
      this.totalBytes,
      'cache totalBytes must not underflow'
    );
    this.persist();
  }

  async settled(): Promise<void> {
    await this.loaded;
    await this.sweeping;
    await this.removals.settled();
    for (let turn = 0; turn < MAX_INDEX_WRITES; turn++) {
      this.flush();
      const current = this.persisting;
      await current;
      if (!this.dirty && current === this.persisting) return;
    }
  }

  keys(): readonly string[] {
    return [...this.entries.keys()];
  }

  private load(): Promise<void> {
    assert.nonNegativeInteger(
      this.totalBytes,
      'cache totalBytes must remain non-negative'
    );
    if (this.lifetime.signal.aborted) return Promise.resolve();
    this.loaded ??= this.readIndex().then((indexed) => {
      void this.startSweep(indexed);
    });
    return this.loaded;
  }

  private startSweep(indexed: boolean): Promise<void> {
    assert.ok(
      indexed || this.entries.size === 0,
      'a sweep without an index starts from an empty cache'
    );
    this.sweeping ??= this.sweep(indexed)
      .catch(() => undefined)
      .finally(() => {
        this.sweeping = undefined;
      });
    return this.sweeping;
  }

  private forgetMissing(
    known: readonly string[],
    listed: ReadonlySet<string>
  ): void {
    for (const key of known)
      if (!listed.has(key) && !this.writing.has(key)) this.forget(key);
  }

  private async readIndex(): Promise<boolean> {
    assert.equals(this.entries.size, 0, 'load index only into an empty cache');
    const stored = await this.store.get(TTS_AUDIO_INDEX_KEY).catch(() => null);
    if (stored === null) return false;
    const text = await new Response(stored.body).text().catch(() => '');
    const index = parseIndex(text);
    if (!index || this.lifetime.signal.aborted) return false;
    this.lastIndex = text;
    for (const [key, bytes] of index) this.place(key, bytes);
    this.evict();
    return true;
  }

  private occupied(key: string): boolean {
    return (
      RESERVED_KEYS.has(key) ||
      this.entries.has(key) ||
      this.writing.has(key) ||
      this.removals.has(key)
    );
  }

  private async sweep(indexed: boolean): Promise<void> {
    const { signal } = this.lifetime;
    await nextTurn(this.timers, signal);
    if (signal.aborted) return;
    const known = this.keys();
    const keys = await this.store.listKeys('', signal);
    if (signal.aborted) return;
    this.forgetMissing(known, new Set(keys));
    let scanned = 0;
    try {
      for (const key of keys) {
        if (this.occupied(key)) continue;
        if (scanned === AUDIO_BATCH) {
          await nextTurn(this.timers, signal);
          scanned = 0;
        }
        if (signal.aborted) return;
        scanned++;
        await this.claim(key, indexed);
      }
    } finally {
      if (this.dirty) this.persist();
    }
  }

  private async claim(key: string, indexed: boolean): Promise<void> {
    if (this.occupied(key)) return;
    if (indexed && !/^[0-9a-f]{32}$/.test(key)) this.removals.enqueue(key);
    else await this.adopt(key);
  }

  private async adopt(key: string): Promise<void> {
    const bytes = await objectSize(this.store, key);
    if (bytes === null || this.lifetime.signal.aborted || this.occupied(key))
      return;
    assert.nonNegativeInteger(
      bytes,
      'stored recording length must be non-negative'
    );
    if (!bytes) return this.removals.enqueue(key);
    this.place(key, bytes);
    this.evict();
    this.dirty = true;
  }

  private remember(key: string, bytes: number): void {
    this.place(key, bytes);
    this.evict();
    this.persist();
  }

  private place(key: string, bytes: number): void {
    assert.nonEmptyString(key, 'cache key must be non-empty');
    assert.nonNegativeInteger(
      bytes,
      'cached entry byte size must be a non-negative integer'
    );
    this.totalBytes -= this.entries.get(key) ?? 0;
    this.entries.delete(key);
    this.entries.set(key, bytes);
    this.totalBytes += bytes;
  }

  private overLimit(): boolean {
    return (
      this.entries.size > this.limits.maxEntries ||
      (this.totalBytes > this.limits.maxBytes && this.entries.size > 1)
    );
  }

  private evict(): void {
    assert.nonNegativeInteger(
      this.totalBytes,
      'cache totalBytes must remain non-negative before eviction'
    );
    if (!this.overLimit()) return;
    for (const [key, bytes] of this.entries) {
      if (!this.overLimit()) break;
      this.entries.delete(key);
      this.totalBytes -= bytes;
      if (!this.writing.has(key)) this.removals.enqueue(key);
    }
    this.persist();
  }

  private persist(): void {
    assert.nonNegativeInteger(
      this.totalBytes,
      'cache totalBytes must remain non-negative when persisting'
    );
    if (this.lifetime.signal.aborted) return;
    this.dirty = true;
    if (this.cancelIndex || this.queued) return;
    const timers = this.timers;
    if (!timers) return this.flush();
    const handle = timers.setTimeout(() => this.flush(), INDEX_DELAY_MS);
    this.cancelIndex = () => timers.clearTimeout(handle);
  }

  private flush(): void {
    assert.ok(
      !this.cancelIndex || !this.queued,
      'at most one index snapshot may be queued'
    );
    this.cancelIndex?.();
    this.cancelIndex = undefined;
    if (!this.dirty || this.queued) return;
    this.queued = true;
    this.persisting = this.writeIndex(this.persisting);
  }

  private async writeIndex(previous: Promise<void> | undefined): Promise<void> {
    await previous;
    this.queued = false;
    assert.nonNegativeInteger(
      this.totalBytes,
      'cache totalBytes must remain non-negative when writing index'
    );
    this.dirty = false;
    const text = JSON.stringify([...this.entries]);
    if (text !== this.lastIndex) {
      try {
        await this.store.put(
          TTS_AUDIO_INDEX_KEY,
          new TextEncoder().encode(text),
          'application/json'
        );
        this.lastIndex = text;
      } catch {
        this.lastIndex = undefined;
      }
    }
  }
}
