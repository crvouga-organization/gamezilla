import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import {
  parseRoomLiveState,
  type RoomLiveState,
  roomLiveState,
  supersededLiveState,
} from '@platform/room-shared/live-state';
import type { RoomIdentityErasure } from '@platform/room-shared/room-service';
import { eraseRoomIdentity } from '@platform/room-shared/room-service';
import type {
  CommandCommit,
  CommandDedupOutcome,
  CommitOptions,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import type { LogEntry, RoomModuleName } from '@platform/room-shared/types';
import {
  MAX_UNSAVED_READ_ENTRIES,
  type ReturnedEntries,
  type TakenBack,
  type UnsavedStore,
} from '@platform/room-shared/unsaved';
import {
  encodeEventBatch,
  entriesOf,
  eventRows,
  type KeyedEventRow,
  mergedStoredEntries,
  type StoredEventRow,
  type StoredLogEntry,
  selectLastRow,
  stripStoredCid,
  unpackStoredRow,
} from './event-rows';
import { PackedStorage } from './packed-storage';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey, roomDoKeyNs } from './storage-keys';
import type { RoomDoMeta } from './storage-migrate';
import { migrateLegacyBlobToV3, putEntriesBatched } from './storage-migrate';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from './types';
import { type TailOptions, UnsavedTail } from './unsaved-tail';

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

export class DurableObjectRoomStorage
  implements RoomStorage, FlushableRoomStorage
{
  private readonly kv: PackedStorage;
  private readonly ns: RoomDoKeyNs;
  private readonly dedupCache = new Map<string, CommandDedupOutcome>();
  private migratePromise: Promise<void> | null = null;
  private migrated = false;
  private hydratedEventDedup = false;
  private lastSeq: number | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  private readonly tail: UnsavedTail;
  readonly unsaved: UnsavedStore = {
    read: async (topic) => {
      await this.ensureV3();
      return this.tail.sealed(topic);
    },
    save: () => this.flush(),
    takeBack: (topic, returned) =>
      this.inTurn(() => this.takeBack(topic, returned)),
    missingSince: (_topic, now) => this.missingSince(now),
    settle: () => this.inTurn(() => this.settle()),
  };

  constructor(
    kv: DurableObjectKvStorage,
    moduleName?: RoomModuleName,
    tail?: TailOptions
  ) {
    assert.defined(kv, 'DurableObjectRoomStorage kv must be defined');
    this.kv = new PackedStorage(kv);
    this.ns = roomDoKeyNs(moduleName);
    this.tail = new UnsavedTail(tail);
  }

  private async inTurn<T>(write: () => Promise<T>): Promise<T> {
    assert.defined(this.kv, 'a room writes to its storage');
    await this.ensureV3();
    const turn = this.writes.then(write);
    this.writes = turn.catch(() => undefined);
    return turn;
  }

  hasPending(): boolean {
    return this.tail.mayGrow;
  }

  flush(): Promise<void> {
    return this.inTurn(() => this.saveWaiting());
  }

  private async saveWaiting(): Promise<void> {
    if (!this.tail.mayGrow) return;
    const last = this.tail.entries.at(-1);
    if (last === undefined) return this.nothingFollows();
    const row = encodeEventBatch(this.tail.entries, null);
    await this.kv.transaction((tx) => tx.put(eventKey(this.ns, last.seq), row));
    this.tail.saved(last.seq, null);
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
    const tail = await this.lastKeyedRow(this.kv);
    this.tail.wakeAfter(tail?.row ?? null);
    this.migrated = true;
  }

  private async lastKeyedRow(
    tx: DurableObjectKvTransaction
  ): Promise<KeyedEventRow | null> {
    const [singleRow, listed] = await Promise.all([
      tx.get<StoredEventRow>(this.ns.singleLog),
      tx.list<StoredEventRow>({
        prefix: this.ns.eventPrefix,
        reverse: true,
        limit: 1,
      }),
    ]);
    return selectLastRow(this.ns.singleLog, singleRow, listed);
  }

  private async hydrateInlineDedup(): Promise<void> {
    assert.nonEmptyString(this.ns.eventPrefix, 'eventPrefix non-empty');
    if (this.hydratedEventDedup) return;
    const [singleRow, listed] = await Promise.all([
      this.kv.get<StoredEventRow>(this.ns.singleLog),
      this.kv.list<StoredEventRow>({ prefix: this.ns.eventPrefix }),
    ]);
    for (const stored of mergedStoredEntries(singleRow, listed.values())) {
      const entry = this.noteDecided(stored);
      if (this.lastSeq === null || entry.seq > this.lastSeq)
        this.lastSeq = entry.seq;
    }
    this.hydratedEventDedup = true;
  }

  private noteDecided(stored: StoredLogEntry): LogEntry {
    const { entry, commandId } = stripStoredCid(stored);
    if (commandId === undefined) return entry;
    const known = this.dedupCache.get(commandId);
    const earlier = known?.kind === 'committed' ? known.entries : [];
    if (entry.seq > (earlier.at(-1)?.seq ?? 0))
      this.dedupCache.set(commandId, {
        kind: 'committed',
        entries: [...earlier, entry],
      });
    return entry;
  }

  private collectEntries(
    rows: Iterable<StoredLogEntry>,
    out: LogEntry[],
    state: { lastEmittedSeq: number },
    limit: number | undefined
  ): void {
    for (const stored of rows) {
      const entry = this.noteDecided(stored);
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
    const waitingBefore = this.tail.entries;
    const [singleRow, listed] = await Promise.all([
      this.kv.get<StoredEventRow>(this.ns.singleLog),
      this.kv.list<StoredEventRow>({
        prefix: this.ns.eventPrefix,
        startAfter: eventKey(this.ns, afterSeq),
        ...(limit === undefined ? {} : { limit }),
      }),
    ]);
    const entries: LogEntry[] = [];
    const state = { lastEmittedSeq: afterSeq };
    const stored = mergedStoredEntries(singleRow, listed.values());
    this.collectEntries(stored, entries, state, limit);
    this.collectEntries(waitingBefore, entries, state, limit);
    this.collectEntries(this.tail.entries, entries, state, limit);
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
      const singleLog = await tx.get<StoredEventRow>(this.ns.singleLog);
      if (singleLog !== undefined)
        await tx.put(this.ns.singleLog, eraseRoomIdentity(singleLog, erasure));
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
      if (this.tail.isMissing) await tx.delete(this.ns.missingSince);
    });
    this.dedupCache.clear();
    this.hydratedEventDedup = false;
    this.lastSeq = null;
    this.tail.saved(invalidation.entry.seq, null);
  }

  forget(): Promise<void> {
    assert.nonEmptyString(this.ns.everything, 'a room forgets what is its own');
    return this.inTurn(async () => {
      this.hydratedEventDedup = false;
      this.lastSeq = null;
      await this.kv.deleteAllOf(this.ns.everything);
      this.tail.saved(0, null);
      this.dedupCache.clear();
      this.lastSeq = 0;
    });
  }

  async getLastSeq(_topic: string): Promise<number> {
    await this.ensureV3();
    return this.readLastSeq();
  }

  private async undecided(
    topic: string,
    commits: readonly CommandCommit[]
  ): Promise<CommandCommit[]> {
    const open: CommandCommit[] = [];
    for (const commit of commits) {
      assert.nonEmptyString(
        commit.commandId,
        'commitCommand commandId must be non-empty'
      );
      const decided = await this.getDedupOutcome(topic, commit.commandId);
      if (decided?.kind === 'rejected')
        throw new Error(
          `DurableObjectRoomStorage.commitCommand: ${commit.commandId} was already refused`
        );
      if (decided === null) open.push(commit);
    }
    return open;
  }

  commitCommand(
    topic: string,
    commandId: string,
    entries: LogEntry[]
  ): Promise<void> {
    return this.commitCommands(topic, [{ commandId, entries }]);
  }

  commitCommands(
    topic: string,
    commits: readonly CommandCommit[],
    options: CommitOptions = { mayWait: false }
  ): Promise<void> {
    return this.inTurn(() => this.commitInTurn(topic, commits, options));
  }

  private async commitInTurn(
    topic: string,
    commits: readonly CommandCommit[],
    { mayWait }: CommitOptions
  ): Promise<void> {
    assert.ok(!this.tail.isMissing, 'a room that misses entries adds none');
    const open = await this.undecided(topic, commits);
    if (open.length === 0) return;
    const newEntries = open.flatMap((commit) => commit.entries);
    const prevLast = await this.readLastSeq();
    validateSequentialEntries(prevLast, newEntries);
    const last = newEntries.at(-1)?.seq ?? prevLast;
    if (!mayWait || !this.tail.keep(entriesOf(open)))
      await this.saveRows(open, last, this.tail.keyFor(mayWait));
    this.lastSeq = last;
    for (const { commandId, entries } of open)
      this.dedupCache.set(commandId, { kind: 'committed', entries });
  }

  private async saveRows(
    commits: readonly CommandCommit[],
    last: number,
    moreKey: string | null
  ): Promise<void> {
    const rows = eventRows(this.ns, this.tail.entries, commits, moreKey);
    try {
      await this.kv.transaction((tx) => putEntriesBatched(tx, rows));
    } catch (error) {
      assert.nonNegativeInteger(last, 'a failed save leaves the log as it was');
      this.lastSeq = null;
      this.hydratedEventDedup = false;
      throw error;
    }
    if (!this.tail.saved(last, moreKey)) await this.nothingFollows();
  }

  private async nothingFollows(): Promise<void> {
    const tail = await this.lastKeyedRow(this.kv);
    if (tail === null) return;
    const closed = encodeEventBatch(unpackStoredRow(tail.row), null);
    await this.kv.transaction(async (tx) => {
      await tx.put(tail.key, closed);
      if (this.tail.isMissing) await tx.delete(this.ns.missingSince);
    });
    this.tail.saved(tail.seq, null);
  }

  private async missingSince(now: number): Promise<number | null> {
    await this.ensureV3();
    if (!this.tail.isMissing) return null;
    const known = await this.kv.get<number>(this.ns.missingSince);
    if (known === undefined) await this.kv.put(this.ns.missingSince, now);
    return known ?? now;
  }

  private async settle(): Promise<void> {
    if (this.tail.isMissing) await this.nothingFollows();
  }

  private async takeBack(
    topic: string,
    returned: ReturnedEntries
  ): Promise<TakenBack> {
    if (!this.tail.isMissing || !this.tail.hasSealKey) return 'refused';
    const lastSeq = await this.readLastSeq();
    if (
      !Number.isSafeInteger(returned.after) ||
      returned.after < 0 ||
      returned.after > lastSeq ||
      lastSeq - returned.after > MAX_UNSAVED_READ_ENTRIES
    )
      return 'refused';
    const own = await this.loadEventsAfter(
      topic,
      returned.after,
      MAX_UNSAVED_READ_ENTRIES
    );
    const beyond = await this.tail.beyond(topic, own, returned);
    if (beyond.outcome !== 'restored') return beyond.outcome;
    const last = present(beyond.entries.at(-1), 'a returned entry');
    const row = encodeEventBatch(beyond.entries, beyond.key);
    await this.kv.transaction((tx) => tx.put(eventKey(this.ns, last.seq), row));
    this.tail.returned(last.seq);
    this.lastSeq = last.seq;
    this.hydratedEventDedup = false;
    return 'restored';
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
    const tail = await this.lastKeyedRow(tx);
    if (tail !== null) return tail.seq;
    const meta = await tx.get<RoomDoMeta>(this.ns.meta);
    return meta?.lastSeq ?? 0;
  }

  private async readLastSeq(): Promise<number> {
    assert.nonEmptyString(
      this.ns.meta,
      'room DO metadata key must be non-empty'
    );
    if (this.lastSeq !== null) return this.lastSeq;
    const saved = await this.readLastSeqFrom(this.kv);
    const lastSeq = Math.max(saved, this.tail.entries.at(-1)?.seq ?? 0);
    this.lastSeq = lastSeq;
    return lastSeq;
  }
}
