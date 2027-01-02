import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Message } from '@platform/message-shared/message';
import {
  parseRoomLiveState,
  type RoomLiveState,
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
import { entriesOf, type StoredLogEntry } from './event-rows';
import { PackedStorage } from './packed-storage';
import {
  closeGroupedTailInStorage,
  type FlushableRoomStorage,
  isFlushableRoomStorage,
  migrateAndReadTail,
  putDedupOutcomeInStorage,
  readOrStampMissingSince,
  readStoredEntries,
  replaceLiveStateInStorage,
} from './storage-helpers';
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, roomDoKeyNs } from './storage-keys';
import {
  emptyDedupRows,
  eraseIdentityInStorage,
  writeSingleLogRows,
} from './storage-migrate';
import {
  readLastSeqFrom,
  requireRoomTip,
  validateSequentialEntries,
} from './storage-tip';
import type { DurableObjectKvStorage } from './types';
import { type TailOptions, UnsavedTail } from './unsaved-tail';

export { type FlushableRoomStorage, isFlushableRoomStorage };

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
  private hasPersistedRows = false;
  private deferredOpening: readonly StoredLogEntry[] = [];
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

  pinOpening(): Promise<void> | undefined {
    if (this.deferredOpening.length === 0) return undefined;
    if (this.tail.holdOpening(this.deferredOpening)) return undefined;
    return this.inTurn(() => this.flushDeferred());
  }

  flush(): Promise<void> {
    return this.inTurn(() => this.saveWaiting());
  }

  private async flushDeferred(): Promise<void> {
    if (this.deferredOpening.length === 0) return;
    const added = this.deferredOpening;
    await this.writeLog({ added, moreKey: null, expectedTip: 0 });
    this.deferredOpening = [];
    this.tail.releaseHolders();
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
    this.hasPersistedRows = true;
  }

  private ensureV3(): Promise<void> | void {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    if (this.migrated) return;
    this.migratePromise ??= this.runMigrateIfNeeded();
    return this.migratePromise;
  }

  private async runMigrateIfNeeded(): Promise<void> {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    const state = await migrateAndReadTail(this.kv, this.ns);
    this.legacyRowsPresent = state.legacyRowsPresent;
    this.hasPersistedRows = state.hasPersistedRows;
    this.tail.wakeAfter(state.tailRow);
    if (!this.hasPersistedRows) {
      this.deferredOpening = this.tail.heldOpening();
      for (const stored of this.deferredOpening) this.noteDecided(stored);
      if (this.deferredOpening.length > 0)
        this.lastSeq = this.deferredOpening.at(-1)?.seq ?? 0;
    }
    this.migrated = true;
  }

  private async hydrateInlineDedup(): Promise<void> {
    assert.nonEmptyString(this.ns.eventPrefix, 'eventPrefix non-empty');
    if (this.hydratedEventDedup) return;
    const storedRows = await readStoredEntries(this.kv, this.ns);
    for (const stored of [...storedRows, ...this.deferredOpening]) {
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
    const deferredBefore = this.deferredOpening;
    const waitingBefore = this.tail.entries;
    const stored = await readStoredEntries(this.kv, this.ns, afterSeq, limit);
    const entries: LogEntry[] = [];
    const state = { lastEmittedSeq: afterSeq };
    this.collectEntries(stored, entries, state, limit);
    this.collectEntries(deferredBefore, entries, state, limit);
    this.collectEntries(this.deferredOpening, entries, state, limit);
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
    await this.inTurn(() => this.flushDeferred());
    const result = await replaceLiveStateInStorage({
      kv: this.kv,
      ns: this.ns,
      expectedSeq,
      payload,
      revision,
    });
    if (!result.replaced) {
      if (result.currentSeq !== undefined) this.lastSeq = result.currentSeq;
      return false;
    }
    if (result.wrote) this.hasPersistedRows = true;
    return true;
  }

  async eraseIdentity(
    _topic: string,
    erasure: RoomIdentityErasure,
    invalidation: { commandId: string; entry: LogEntry }
  ): Promise<void> {
    assert.nonEmptyString(invalidation.commandId, 'commandId non-empty');
    await this.ensureV3();
    await this.flush();
    await this.inTurn(() => this.flushDeferred());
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
    if (erased) {
      this.legacyRowsPresent = false;
      this.hasPersistedRows = true;
    }
    this.lastSeq = null;
    this.tail.saved(invalidation.entry.seq, null);
  }

  forget(): Promise<void> {
    assert.nonEmptyString(this.ns.everything, 'a room forgets what is its own');
    return this.inTurn(async () => {
      const hadDeferred = this.deferredOpening.length > 0;
      this.hydratedEventDedup = false;
      this.legacyRowsPresent = false;
      this.lastSeq = null;
      if (this.hasPersistedRows) await this.kv.deleteAllOf(this.ns.everything);
      this.deferredOpening = [];
      this.hasPersistedRows = false;
      if (hadDeferred && !this.tail.hasSealKey) this.tail.releaseHolders();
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
    { mayWait, mayDefer }: CommitOptions
  ): Promise<void> {
    assert.ok(!this.tail.isMissing, 'a room that misses entries adds none');
    const open = await this.undecided(topic, commits);
    if (open.length === 0) return;
    const newEntries = open.flatMap((commit) => commit.entries);
    const prevLast = await this.readLastSeq();
    validateSequentialEntries(prevLast, newEntries);
    const last = newEntries.at(-1)?.seq ?? prevLast;
    if (
      mayDefer === true &&
      prevLast === 0 &&
      newEntries.length > 0 &&
      this.deferredOpening.length === 0 &&
      !this.hasPersistedRows
    ) {
      this.deferredOpening = entriesOf(open);
      this.tail.holdOpening(this.deferredOpening);
    } else if (!mayWait || !this.tail.keep(entriesOf(open))) {
      await this.saveRows(
        open,
        prevLast - this.tail.entries.length,
        last,
        this.tail.keyFor(mayWait)
      );
    }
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
    const deferred = this.deferredOpening;
    try {
      await this.writeLog({
        added: [...deferred, ...this.tail.entries, ...entriesOf(commits)],
        moreKey,
        expectedTip: expected - deferred.length,
        extraRows: emptyDedupRows(this.ns, commits),
      });
    } catch (error) {
      assert.nonNegativeInteger(last, 'a failed save leaves the log as it was');
      this.lastSeq = null;
      this.hydratedEventDedup = false;
      this.dedup.clearAbsent();
      throw error;
    }
    this.deferredOpening = [];
    if (moreKey === null && deferred.length > 0 && !this.tail.hasSealKey)
      this.tail.releaseHolders();
    if (!this.tail.saved(last, moreKey)) await this.nothingFollows(last);
  }

  private async nothingFollows(
    expected = this.lastSeq,
    keepLate = false
  ): Promise<void> {
    const { through, lateKey } = await closeGroupedTailInStorage({
      kv: this.kv,
      ns: this.ns,
      expected,
      isMissing: this.tail.isMissing,
      keepLate,
    });
    this.tail.saved(through, null, lateKey);
  }

  private async missingSince(now: number): Promise<number | null> {
    await this.ensureV3();
    return this.tail.isMissing
      ? readOrStampMissingSince(this.kv, this.ns.missingSince, now)
      : null;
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
    await this.inTurn(() => this.flushDeferred());
    if ((await this.getDedupOutcome(_topic, commandId)) !== null) return;
    this.dedup.forgetAbsent(commandId);
    const { saved, wrote } = await putDedupOutcomeInStorage({
      kv: this.kv,
      ns: this.ns,
      expected: await this.readLastSeq(),
      commandId,
      outcome,
    });
    if (wrote) this.hasPersistedRows = true;
    this.dedup.set(commandId, saved);
  }

  private async readLastSeq(): Promise<number> {
    assert.nonEmptyString(this.ns.meta, 'room DO metadata key non-empty');
    if (this.lastSeq !== null) return this.lastSeq;
    const saved = await readLastSeqFrom(this.ns, this.kv);
    if (saved > 0) {
      this.deferredOpening = [];
      this.hasPersistedRows = true;
    }
    const lastSeq = Math.max(
      saved,
      this.deferredOpening.at(-1)?.seq ?? 0,
      this.tail.entries.at(-1)?.seq ?? 0
    );
    this.lastSeq = lastSeq;
    return lastSeq;
  }
}
