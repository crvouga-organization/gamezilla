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
import { DedupOutcomeCache } from './dedup-cache';
import {
  encodeEventBatch,
  entriesOf,
  mergedStoredEntries,
  moreMayFollow,
  type StoredEventRow,
  type StoredLogEntry,
  unpackStoredRow,
} from './event-rows';
import { PackedStorage } from './packed-storage';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey, roomDoKeyNs } from './storage-keys';
import type { RoomDoMeta } from './storage-migrate';
import {
  emptyDedupRows,
  eraseIdentityInStorage,
  migrateLegacyBlobToV3,
  writeSingleLogRows,
} from './storage-migrate';
import {
  lastKeyedRow,
  readLastSeqFrom,
  requireRoomTip,
  selectLastRow,
  validateSequentialEntries,
} from './storage-tip';
import type { DurableObjectKvStorage } from './types';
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

export class DurableObjectRoomStorage
  implements RoomStorage, FlushableRoomStorage
{
  private readonly kv: PackedStorage;
  private readonly ns: RoomDoKeyNs;
  private readonly dedup = new DedupOutcomeCache();
  private migratePromise: Promise<void> | null = null;
  private migrated = false;
  private hydratedEventDedup = false;
  private legacyRowsPresent = true;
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
    await this.writeLog({
      added: this.tail.entries,
      moreKey: null,
      expectedTip: last.seq - this.tail.entries.length,
    });
    this.tail.saved(last.seq, null);
  }

  private async writeLog(args: {
    readonly added: readonly StoredLogEntry[];
    readonly moreKey: string | null;
    readonly expectedTip: number;
    readonly extraRows?: Record<string, unknown>;
    readonly lateKey?: string | null;
  }): Promise<void> {
    assert.ok(this.migrated, 'room storage must migrate before writing log');
    assert.nonNegativeInteger(args.expectedTip, 'writeLog expectedTip');
    await this.kv.transaction(async (tx) => {
      const singleRow = await requireRoomTip(this.ns, tx, args.expectedTip);
      await writeSingleLogRows({
        singleRow,
        tx,
        ns: this.ns,
        added: args.added,
        moreKey: args.moreKey,
        lateKey: args.lateKey ?? null,
        compactLegacy: this.legacyRowsPresent,
        ...(args.extraRows === undefined ? {} : { extraRows: args.extraRows }),
      });
    });
    this.legacyRowsPresent = false;
  }

  private ensureV3(): Promise<void> | void {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    if (this.migrated) return;
    this.migratePromise ??= this.runMigrateIfNeeded();
    return this.migratePromise;
  }

  private async runMigrateIfNeeded(): Promise<void> {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    const meta = await this.kv.get<RoomDoMeta>(this.ns.meta);
    if (meta === undefined) await migrateLegacyBlobToV3(this.kv, this.ns);
    const listOpts = { prefix: this.ns.eventPrefix, reverse: true, limit: 1 };
    const [singleRow, listed] = await Promise.all([
      this.kv.get<StoredEventRow>(this.ns.singleLog),
      this.kv.list<StoredEventRow>(listOpts),
    ]);
    this.legacyRowsPresent = listed.size > 0;
    const tail = selectLastRow(this.ns.singleLog, singleRow, listed);
    this.tail.wakeAfter(tail?.row ?? null);
    this.migrated = true;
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
    return this.dedup.noteCommitted(stored);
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
    const listOpts = {
      prefix: this.ns.eventPrefix,
      startAfter: eventKey(this.ns, afterSeq),
      ...(limit === undefined ? {} : { limit }),
    };
    const [singleRow, listed] = await Promise.all([
      this.kv.get<StoredEventRow>(this.ns.singleLog),
      this.kv.list<StoredEventRow>(listOpts),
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
      )
        this.lastSeq = tail.seq;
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
    assert.nonNegativeInteger(expectedSeq, 'expectedSeq must be non-negative');
    await this.ensureV3();
    await this.flush();
    const liveState =
      payload === null ? null : roomLiveState(expectedSeq, payload, revision);
    return this.kv.transaction(async (tx) => {
      const [currentSeq, previous] = await Promise.all([
        readLastSeqFrom(this.ns, tx),
        tx.get<RoomLiveState>(this.ns.liveState),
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
    assert.nonEmptyString(invalidation.commandId, 'commandId non-empty');
    await this.ensureV3();
    await this.flush();
    const erased = await this.kv.transaction((tx) =>
      eraseIdentityInStorage({
        tx,
        ns: this.ns,
        erasure,
        invalidation,
        clearMissingSince: this.tail.isMissing,
      })
    );
    this.dedup.clear();
    this.hydratedEventDedup = false;
    if (erased) this.legacyRowsPresent = false;
    this.lastSeq = null;
    this.tail.saved(invalidation.entry.seq, null);
  }

  forget(): Promise<void> {
    assert.nonEmptyString(this.ns.everything, 'a room forgets what is its own');
    return this.inTurn(async () => {
      this.hydratedEventDedup = false;
      this.legacyRowsPresent = false;
      this.lastSeq = null;
      await this.kv.deleteAllOf(this.ns.everything);
      this.tail.saved(0, null);
      this.dedup.clear();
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
          `commitCommand: ${commit.commandId} was already refused`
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
      await this.saveRows(
        open,
        prevLast - this.tail.entries.length,
        last,
        this.tail.keyFor(mayWait)
      );
    this.lastSeq = last;
    for (const { commandId, entries } of open)
      this.dedup.set(commandId, { kind: 'committed', entries });
  }

  private async saveRows(
    commits: readonly CommandCommit[],
    expected: number,
    last: number,
    moreKey: string | null
  ): Promise<void> {
    const added = [...this.tail.entries, ...entriesOf(commits)];
    try {
      await this.writeLog({
        added,
        moreKey,
        expectedTip: expected,
        extraRows: emptyDedupRows(this.ns, commits),
      });
    } catch (error) {
      assert.nonNegativeInteger(last, 'a failed save leaves the log as it was');
      this.lastSeq = null;
      this.hydratedEventDedup = false;
      this.dedup.clearAbsent();
      throw error;
    }
    if (!this.tail.saved(last, moreKey)) await this.nothingFollows(last);
  }

  private async nothingFollows(
    expected = this.lastSeq,
    keepLate = false
  ): Promise<void> {
    const { through, lateKey } = await this.kv.transaction(async (tx) => {
      const tail = await lastKeyedRow(this.ns, tx);
      if (expected !== null && expected !== (tail?.seq ?? 0))
        throw new Error('room log changed before the grouped save closed');
      if (tail === null) return { through: 0, lateKey: null };
      const late = keepLate ? moreMayFollow(tail.row) : null;
      const encoded = encodeEventBatch(unpackStoredRow(tail.row), null, late);
      await tx.put(tail.key, encoded);
      if (this.tail.isMissing) await tx.delete(this.ns.missingSince);
      return { through: tail.seq, lateKey: late };
    });
    this.tail.saved(through, null, lateKey);
  }

  private async missingSince(now: number): Promise<number | null> {
    await this.ensureV3();
    if (!this.tail.isMissing) return null;
    const known = await this.kv.get<number>(this.ns.missingSince);
    if (known === undefined) await this.kv.put(this.ns.missingSince, now);
    return known ?? now;
  }

  private async settle(): Promise<void> {
    if (this.tail.isMissing) await this.nothingFollows(this.lastSeq, true);
  }

  private async takeBack(
    topic: string,
    returned: ReturnedEntries
  ): Promise<TakenBack> {
    if (!this.tail.canTakeBack) return 'refused';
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
    await this.writeLog({
      added: beyond.entries,
      moreKey: this.tail.isMissing ? beyond.key : null,
      expectedTip: lastSeq,
      lateKey: this.tail.isMissing ? null : beyond.key,
    });
    this.tail.returned(last.seq);
    this.lastSeq = last.seq;
    this.hydratedEventDedup = false;
    this.dedup.clearAbsent();
    return 'restored';
  }

  async getDedupOutcome(
    _topic: string,
    commandId: string
  ): Promise<CommandDedupOutcome | null> {
    await this.ensureV3();
    const cached = this.dedup.get(commandId);
    if (cached !== undefined) return cached;
    await this.hydrateInlineDedup();
    const afterHydrate = this.dedup.get(commandId);
    if (afterHydrate !== undefined) return afterHydrate;
    if (this.dedup.hasAbsent(commandId)) return null;
    const outcome = await this.kv.get<CommandDedupOutcome>(
      dedupKey(this.ns, commandId)
    );
    if (outcome !== undefined) this.dedup.set(commandId, outcome);
    else this.dedup.noteAbsent(commandId);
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
    this.dedup.forgetAbsent(commandId);
    const expected = await this.readLastSeq();
    const key = dedupKey(this.ns, commandId);
    const saved = await this.kv.transaction(async (tx) => {
      await requireRoomTip(this.ns, tx, expected);
      const decided = await tx.get<CommandDedupOutcome>(key);
      if (decided !== undefined) return decided;
      await tx.put(key, outcome);
      return outcome;
    });
    this.dedup.set(commandId, saved);
  }

  private async readLastSeq(): Promise<number> {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    if (this.lastSeq !== null) return this.lastSeq;
    const saved = await readLastSeqFrom(this.ns, this.kv);
    const lastSeq = Math.max(saved, this.tail.entries.at(-1)?.seq ?? 0);
    this.lastSeq = lastSeq;
    return lastSeq;
  }
}
