import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Message } from '@pkgs/message-shared-ts/message';
import {
  parseRoomLiveState,
  type RoomLiveState,
  roomLiveState,
  supersededLiveState,
} from '@pkgs/room-root-shared-ts/live-state';
import type { RoomIdentityErasure } from '@pkgs/room-root-shared-ts/room-service';
import { eraseRoomIdentity } from '@pkgs/room-root-shared-ts/room-service';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@pkgs/room-root-shared-ts/server-core-storage';
import type { LogEntry, RoomModuleName } from '@pkgs/room-root-shared-ts/types';
import type { MoveReceiptPayload, SignedMoveReceipt } from './move-receipt';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey, roomDoKeyNs } from './storage-keys';
import type { RoomDoMeta } from './storage-migrate';
import { migrateLegacyBlobToV3, putEntriesBatched } from './storage-migrate';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from './types';

type StoredLogEntry = LogEntry & { readonly _cid?: string };
type StoredEventBatch = { readonly _batch: readonly StoredLogEntry[] };
type StoredEventRow = StoredLogEntry | StoredEventBatch;

export type { MoveReceiptPayload, SignedMoveReceipt };

export type RoomStorageCoalesceOptions = {
  readonly maxBufferedEvents: number;
  readonly shouldDefer?: (entries: readonly LogEntry[]) => boolean;
  readonly onDirty?: () => void;
};

export interface FlushableRoomStorage {
  flush(): Promise<void>;
  hasPending(): boolean;
}

export function isFlushableRoomStorage(
  storage: RoomStorage
): storage is RoomStorage & FlushableRoomStorage {
  return (
    'flush' in storage &&
    typeof storage.flush === 'function' &&
    'hasPending' in storage &&
    typeof storage.hasPending === 'function'
  );
}

function isStoredEventBatch(row: StoredEventRow): row is StoredEventBatch {
  return '_batch' in row && Array.isArray(row._batch);
}

function unpackStoredRow(row: StoredEventRow): readonly StoredLogEntry[] {
  return isStoredEventBatch(row) ? row._batch : [row];
}

function storedRowLastSeq(row: StoredEventRow): number | null {
  if (!isStoredEventBatch(row)) return row.seq;
  return row._batch.at(-1)?.seq ?? null;
}

function encodeEventBatch(entries: readonly StoredLogEntry[]): StoredEventRow {
  if (entries.length === 1) {
    const [single] = entries;
    if (single !== undefined) return single;
  }
  return { _batch: entries };
}

function validateSequentialEntries(
  prevLast: number,
  entries: readonly LogEntry[]
): void {
  let expect = prevLast + 1;
  for (const entry of entries) {
    if (entry.seq !== expect) {
      throw new Error(
        `DurableObjectRoomStorage.commitCommand: expected seq ${String(expect)}, got ${String(entry.seq)}`
      );
    }
    expect++;
  }
}

function stripStoredCid(stored: StoredLogEntry): {
  readonly entry: LogEntry;
  readonly commandId: string | undefined;
} {
  if (stored._cid === undefined) return { entry: stored, commandId: undefined };
  const { _cid, ...entry } = stored;
  return { entry, commandId: _cid };
}

export class DurableObjectRoomStorage
  implements RoomStorage, FlushableRoomStorage
{
  private readonly ns: RoomDoKeyNs;
  private readonly dedupCache = new Map<string, CommandDedupOutcome>();
  private migratePromise: Promise<void> | null = null;
  private migrated = false;
  private hydratedEventDedup = false;
  private lastSeq: number | null = null;
  private pendingEntries: StoredLogEntry[] = [];
  private inflightFlush: Promise<void> | null = null;

  constructor(
    private readonly kv: DurableObjectKvStorage,
    moduleName?: RoomModuleName,
    private readonly coalesce?: RoomStorageCoalesceOptions
  ) {
    assert.defined(kv, 'DurableObjectRoomStorage kv must be defined');
    this.ns = roomDoKeyNs(moduleName);
  }

  hasPending(): boolean {
    return this.pendingEntries.length > 0;
  }

  async flush(): Promise<void> {
    assert.defined(this.kv, 'storage flush requires kv');
    if (this.inflightFlush !== null) {
      await this.inflightFlush;
    }
    if (this.pendingEntries.length === 0) return;
    const promise = this.writePendingBatch();
    this.inflightFlush = promise;
    try {
      await promise;
    } finally {
      if (this.inflightFlush === promise) {
        this.inflightFlush = null;
      }
    }
  }

  private async writePendingBatch(): Promise<void> {
    assert.defined(this.kv, 'writePendingBatch requires kv');
    await this.ensureV3();
    const batch = this.pendingEntries;
    const lastEntry = batch.at(-1);
    if (lastEntry === undefined) return;
    this.pendingEntries = [];
    const key = eventKey(this.ns, lastEntry.seq);
    const row = encodeEventBatch(batch);
    try {
      await this.kv.transaction((tx) => tx.put(key, row));
    } catch (error) {
      this.pendingEntries = [...batch, ...this.pendingEntries];
      throw error;
    }
  }

  private ensureV3(): Promise<void> | void {
    assert.nonEmptyString(
      this.ns.meta,
      'room DO metadata key must be non-empty'
    );
    if (this.migrated) return;
    if (this.migratePromise === null) {
      this.migratePromise = this.runMigrateIfNeeded();
    }
    return this.migratePromise;
  }

  private async runMigrateIfNeeded(): Promise<void> {
    assert.nonEmptyString(
      this.ns.meta,
      'room DO metadata key must be non-empty'
    );
    const meta = await this.kv.get<RoomDoMeta>(this.ns.meta);
    if (meta === undefined) await migrateLegacyBlobToV3(this.kv, this.ns);
    this.migrated = true;
  }

  private async hydrateInlineDedup(): Promise<void> {
    assert.nonEmptyString(this.ns.eventPrefix, 'eventPrefix non-empty');
    if (this.hydratedEventDedup) return;
    const listed = await this.kv.list<StoredEventRow>({
      prefix: this.ns.eventPrefix,
    });
    for (const row of listed.values()) {
      for (const stored of unpackStoredRow(row)) {
        const { entry, commandId } = stripStoredCid(stored);
        if (commandId !== undefined) {
          this.dedupCache.set(commandId, {
            kind: 'committed',
            entries: [entry],
          });
        }
        if (this.lastSeq === null || entry.seq > this.lastSeq) {
          this.lastSeq = entry.seq;
        }
      }
    }
    this.hydratedEventDedup = true;
  }

  private collectEntries(
    rows: Iterable<StoredLogEntry>,
    out: LogEntry[],
    state: { lastEmittedSeq: number },
    limit: number | undefined
  ): void {
    for (const stored of rows) {
      const { entry, commandId } = stripStoredCid(stored);
      if (commandId !== undefined) {
        this.dedupCache.set(commandId, {
          kind: 'committed',
          entries: [entry],
        });
      }
      if (entry.seq <= state.lastEmittedSeq) continue;
      if (limit !== undefined && out.length >= limit) continue;
      out.push(entry);
      state.lastEmittedSeq = entry.seq;
    }
  }

  async loadEventsAfter(
    _topic: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]> {
    assert.nonNegativeInteger(afterSeq, 'afterSeq must be non-negative');
    await this.ensureV3();
    if (limit !== undefined && limit <= 0) return [];
    const pendingBefore = [...this.pendingEntries];
    const listed = await this.kv.list<StoredEventRow>({
      prefix: this.ns.eventPrefix,
      startAfter: eventKey(this.ns, afterSeq),
      ...(limit === undefined ? {} : { limit }),
    });
    const entries: LogEntry[] = [];
    const state = { lastEmittedSeq: afterSeq };
    for (const row of listed.values()) {
      this.collectEntries(unpackStoredRow(row), entries, state, limit);
    }
    this.collectEntries(pendingBefore, entries, state, limit);
    this.collectEntries(this.pendingEntries, entries, state, limit);
    if (afterSeq === 0 && limit === undefined) {
      this.hydratedEventDedup = true;
      const tail = entries.at(-1);
      if (
        tail !== undefined &&
        (this.lastSeq === null || tail.seq > this.lastSeq)
      ) {
        this.lastSeq = tail.seq;
      }
    }
    return entries;
  }

  async loadLiveState(_topic: string): Promise<RoomLiveState | null> {
    await this.ensureV3();
    return parseRoomLiveState(await this.kv.get(this.ns.liveState));
  }

  async replaceLiveState(
    _topic: string,
    expectedSeq: number,
    payload: Message | null,
    revision?: number
  ): Promise<boolean> {
    assert.nonNegativeInteger(
      expectedSeq,
      'replaceLiveState expectedSeq must be a non-negative integer'
    );
    await this.ensureV3();
    await this.flush();
    const liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload, revision);
    return this.kv.transaction(async (tx) => {
      const [currentSeq, previous] = await Promise.all([
        this.readLastSeqFrom(tx),
        revision === undefined
          ? undefined
          : tx.get<RoomLiveState>(this.ns.liveState),
      ]);
      if (currentSeq !== expectedSeq) {
        this.lastSeq = currentSeq;
        return false;
      }
      if (supersededLiveState(previous, expectedSeq, revision)) return false;
      if (liveState === null) await tx.delete(this.ns.liveState);
      else await tx.put(this.ns.liveState, liveState);
      return true;
    });
  }

  async eraseIdentity(
    _topic: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void> {
    assert.nonEmptyString(
      invalidation.commandId,
      'eraseIdentity invalidation commandId must be non-empty'
    );
    await this.ensureV3();
    await this.flush();
    await this.kv.transaction(async (tx) => {
      if (
        (await tx.get(dedupKey(this.ns, invalidation.commandId))) !== undefined
      )
        return;
      for (const prefix of [this.ns.eventPrefix, this.ns.dedupPrefix]) {
        const entries = await tx.list({ prefix });
        const batch: Record<string, unknown> = {};
        for (const [key, value] of entries) {
          const nextKey = eraseRoomIdentity(key, erasure);
          if (nextKey !== key) await tx.delete(key);
          batch[nextKey] = eraseRoomIdentity(value, erasure);
        }
        await putEntriesBatched(tx, batch);
      }
      const liveState = await tx.get<RoomLiveState>(this.ns.liveState);
      if (liveState !== undefined)
        await tx.put(this.ns.liveState, eraseRoomIdentity(liveState, erasure));
      await tx.put({
        [eventKey(this.ns, invalidation.entry.seq)]: invalidation.entry,
        [dedupKey(this.ns, invalidation.commandId)]: {
          kind: 'committed',
          entries: [invalidation.entry],
        } satisfies CommandDedupOutcome,
        [this.ns.meta]: {
          lastSeq: invalidation.entry.seq,
        } satisfies RoomDoMeta,
      });
    });
    this.dedupCache.clear();
    this.hydratedEventDedup = false;
    this.lastSeq = null;
  }

  async getLastSeq(_topic: string): Promise<number> {
    await this.ensureV3();
    return this.readLastSeq();
  }

  private shouldDeferEntries(newEntries: readonly LogEntry[]): boolean {
    if (this.coalesce === undefined || newEntries.length !== 1) return false;
    return this.coalesce.shouldDefer === undefined
      ? true
      : this.coalesce.shouldDefer(newEntries);
  }

  private async bufferDeferredEntry(
    commandId: string,
    entry: LogEntry
  ): Promise<void> {
    assert.nonEmptyString(commandId, 'deferred entry requires commandId');
    this.pendingEntries.push({ ...entry, _cid: commandId });
    this.lastSeq = entry.seq;
    this.dedupCache.set(commandId, {
      kind: 'committed',
      entries: [entry],
    });
    if (
      this.coalesce !== undefined &&
      this.pendingEntries.length >= this.coalesce.maxBufferedEvents
    ) {
      await this.flush();
      return;
    }
    this.coalesce?.onDirty?.();
  }

  private buildImmediateBatch(
    pending: readonly StoredLogEntry[],
    commandId: string,
    newEntries: LogEntry[],
    outcome: CommandDedupOutcome
  ): Record<string, unknown> {
    const batch: Record<string, unknown> = {};
    if (pending.length > 0) {
      const combined: StoredLogEntry[] = [
        ...pending,
        ...newEntries.map((entry) =>
          newEntries.length === 1 ? { ...entry, _cid: commandId } : entry
        ),
      ];
      const tail = combined.at(-1);
      if (tail !== undefined) {
        batch[eventKey(this.ns, tail.seq)] = encodeEventBatch(combined);
      }
    } else {
      for (const entry of newEntries) {
        batch[eventKey(this.ns, entry.seq)] =
          newEntries.length === 1
            ? ({ ...entry, _cid: commandId } satisfies StoredLogEntry)
            : entry;
      }
    }
    if (newEntries.length !== 1) {
      batch[dedupKey(this.ns, commandId)] = outcome;
    }
    return batch;
  }

  async commitCommand(
    _topic: string,
    commandId: string,
    newEntries: LogEntry[]
  ): Promise<void> {
    assert.nonEmptyString(
      commandId,
      'commitCommand commandId must be non-empty'
    );
    await this.ensureV3();
    if (this.inflightFlush !== null) {
      await this.inflightFlush;
    }
    const decided = await this.getDedupOutcome(_topic, commandId);
    if (decided?.kind === 'committed') return;
    if (decided !== null)
      throw new Error(
        `DurableObjectRoomStorage.commitCommand: ${commandId} was already refused`
      );
    const prevLast = await this.readLastSeq();
    validateSequentialEntries(prevLast, newEntries);
    if (this.shouldDeferEntries(newEntries)) {
      const [single] = newEntries;
      if (single !== undefined) {
        await this.bufferDeferredEntry(commandId, single);
        return;
      }
    }
    const pending = this.pendingEntries;
    this.pendingEntries = [];
    const lastSeq = newEntries.at(-1)?.seq ?? prevLast;
    const outcome: CommandDedupOutcome = {
      kind: 'committed',
      entries: newEntries,
    };
    const batch = this.buildImmediateBatch(
      pending,
      commandId,
      newEntries,
      outcome
    );
    try {
      await this.kv.transaction((tx) => putEntriesBatched(tx, batch));
    } catch (error) {
      if (pending.length > 0) {
        this.pendingEntries = [...pending, ...this.pendingEntries];
      }
      this.lastSeq = null;
      this.hydratedEventDedup = false;
      throw error;
    }
    this.lastSeq = lastSeq;
    this.dedupCache.set(commandId, outcome);
  }

  async getDedupOutcome(
    _topic: string,
    commandId: string
  ): Promise<CommandDedupOutcome | null> {
    await this.ensureV3();
    const cached = this.dedupCache.get(commandId);
    if (cached !== undefined) return cached;
    await this.hydrateInlineDedup();
    const afterHydrate = this.dedupCache.get(commandId);
    if (afterHydrate !== undefined) return afterHydrate;
    const outcome = await this.kv.get<CommandDedupOutcome>(
      dedupKey(this.ns, commandId)
    );
    if (outcome !== undefined) this.dedupCache.set(commandId, outcome);
    return outcome ?? null;
  }

  async putDedupOutcome(
    _topic: string,
    commandId: string,
    outcome: Extract<CommandDedupOutcome, { kind: 'rejected' }>
  ): Promise<void> {
    await this.ensureV3();
    await this.flush();
    if ((await this.getDedupOutcome(_topic, commandId)) !== null) return;
    await this.kv.put(dedupKey(this.ns, commandId), outcome);
    this.dedupCache.set(commandId, outcome);
  }

  private async readLastSeqFrom(
    tx: DurableObjectKvTransaction
  ): Promise<number> {
    const latest = await tx.list<StoredEventRow>({
      prefix: this.ns.eventPrefix,
      reverse: true,
      limit: 1,
    });
    for (const row of latest.values()) {
      const seq = storedRowLastSeq(row);
      if (seq !== null) return seq;
    }
    const meta = await tx.get<RoomDoMeta>(this.ns.meta);
    return meta?.lastSeq ?? 0;
  }

  private async readLastSeq(): Promise<number> {
    assert.nonEmptyString(
      this.ns.meta,
      'room DO metadata key must be non-empty'
    );
    if (this.lastSeq !== null) return this.lastSeq;
    const persisted = await this.readLastSeqFrom(this.kv);
    if (this.pendingEntries.length > 0) {
      this.pendingEntries = this.pendingEntries.filter(
        (entry) => entry.seq > persisted
      );
    }
    const pendingLast = this.pendingEntries.at(-1)?.seq ?? 0;
    const lastSeq = Math.max(persisted, pendingLast);
    this.lastSeq = lastSeq;
    return lastSeq;
  }
}
