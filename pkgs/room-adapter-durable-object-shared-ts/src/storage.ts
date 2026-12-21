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
import type { RoomDoKeyNs } from './storage-keys';
import { dedupKey, eventKey, roomDoKeyNs } from './storage-keys';
import type { RoomDoMeta } from './storage-migrate';
import { migrateLegacyBlobToV3, putEntriesBatched } from './storage-migrate';
import type {
  DurableObjectKvStorage,
  DurableObjectKvTransaction,
} from './types';

type StoredLogEntry = LogEntry & { readonly _cid?: string };

function stripStoredCid(stored: StoredLogEntry): {
  readonly entry: LogEntry;
  readonly commandId: string | undefined;
} {
  if (stored._cid === undefined) return { entry: stored, commandId: undefined };
  const { _cid, ...entry } = stored;
  return { entry, commandId: _cid };
}

export class DurableObjectRoomStorage implements RoomStorage {
  private readonly ns: RoomDoKeyNs;
  private readonly dedupCache = new Map<string, CommandDedupOutcome>();
  private migratePromise: Promise<void> | null = null;
  private migrated = false;
  private hydratedEventDedup = false;
  private lastSeq: number | null = null;

  constructor(
    private readonly kv: DurableObjectKvStorage,
    moduleName?: RoomModuleName
  ) {
    this.ns = roomDoKeyNs(moduleName);
  }

  private ensureV3(): Promise<void> | void {
    if (this.migrated) return;
    if (this.migratePromise === null) {
      this.migratePromise = this.runMigrateIfNeeded();
    }
    return this.migratePromise;
  }

  private async runMigrateIfNeeded(): Promise<void> {
    const meta = await this.kv.get<RoomDoMeta>(this.ns.meta);
    if (meta === undefined) await migrateLegacyBlobToV3(this.kv, this.ns);
    this.migrated = true;
  }

  private async hydrateInlineDedup(): Promise<void> {
    if (this.hydratedEventDedup) return;
    const listed = await this.kv.list<StoredLogEntry>({
      prefix: this.ns.eventPrefix,
    });
    for (const stored of listed.values()) {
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
    this.hydratedEventDedup = true;
  }

  async loadEventsAfter(
    _topic: string,
    afterSeq: number,
    limit?: number
  ): Promise<LogEntry[]> {
    await this.ensureV3();
    const listed = await this.kv.list<StoredLogEntry>({
      prefix: this.ns.eventPrefix,
      startAfter: eventKey(this.ns, afterSeq),
      ...(limit === undefined ? {} : { limit }),
    });
    const entries: LogEntry[] = [];
    for (const stored of listed.values()) {
      const { entry, commandId } = stripStoredCid(stored);
      entries.push(entry);
      if (commandId !== undefined) {
        this.dedupCache.set(commandId, {
          kind: 'committed',
          entries: [entry],
        });
      }
    }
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
    await this.ensureV3();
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
    await this.ensureV3();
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

  async commitCommand(
    _topic: string,
    commandId: string,
    newEntries: LogEntry[]
  ): Promise<void> {
    await this.ensureV3();
    const decided = await this.getDedupOutcome(_topic, commandId);
    if (decided?.kind === 'committed') return;
    if (decided !== null)
      throw new Error(
        `DurableObjectRoomStorage.commitCommand: ${commandId} was already refused`
      );
    const prevLast = await this.readLastSeq();
    let expect = prevLast + 1;
    const batch: Record<string, unknown> = {};
    for (const e of newEntries) {
      if (e.seq !== expect) {
        throw new Error(
          `DurableObjectRoomStorage.commitCommand: expected seq ${String(expect)}, got ${String(e.seq)}`
        );
      }
      batch[eventKey(this.ns, e.seq)] =
        newEntries.length === 1
          ? ({ ...e, _cid: commandId } satisfies StoredLogEntry)
          : e;
      expect++;
    }
    const lastSeq = newEntries.at(-1)?.seq ?? prevLast;
    const outcome: CommandDedupOutcome = {
      kind: 'committed',
      entries: newEntries,
    };
    if (newEntries.length !== 1) {
      batch[dedupKey(this.ns, commandId)] = outcome;
    }
    try {
      await this.kv.transaction((tx) => putEntriesBatched(tx, batch));
    } catch (error) {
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
    if ((await this.getDedupOutcome(_topic, commandId)) !== null) return;
    await this.kv.put(dedupKey(this.ns, commandId), outcome);
    this.dedupCache.set(commandId, outcome);
  }

  private async readLastSeqFrom(
    tx: DurableObjectKvTransaction
  ): Promise<number> {
    const latest = await tx.list<LogEntry>({
      prefix: this.ns.eventPrefix,
      reverse: true,
      limit: 1,
    });
    for (const entry of latest.values()) return entry.seq;
    const meta = await tx.get<RoomDoMeta>(this.ns.meta);
    return meta?.lastSeq ?? 0;
  }

  private async readLastSeq(): Promise<number> {
    if (this.lastSeq !== null) return this.lastSeq;
    const lastSeq = await this.readLastSeqFrom(this.kv);
    this.lastSeq = lastSeq;
    return lastSeq;
  }
}
