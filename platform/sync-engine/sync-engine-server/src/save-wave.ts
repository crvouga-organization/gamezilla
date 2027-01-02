import type { Topic } from '@platform/pubsub-shared/topic';
import { retryConflictingTransaction } from '@platform/sql-client-shared/conflict-retry';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { getRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import type {
  MutationDb,
  TopicPrefetchRow,
} from '@platform/sync-engine-shared/mutations-types';
import type { TopicChanges } from '@platform/sync-engine-shared/owner-changes';
import {
  bindSaveWaveSeal,
  bindSaveWaveTableListener,
  saveWaveTables,
} from '@platform/sync-engine-shared/predicted-write';
import type {
  TopicMap,
  TopicMapCtx,
  TopicMapEntry,
} from '@platform/sync-engine-shared/topic-map';
import { resolveTopicsByRow } from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';

type PrefetchedSlot = {
  readonly table: string;
  readonly dependsOnTables: ReadonlySet<string>;
  readonly match:
    | ((row: Readonly<Record<string, unknown>>) => boolean)
    | undefined;
  readonly promise: Promise<readonly Topic[]>;
  resolved: readonly Topic[] | undefined;
  invalidated: boolean;
};

export type StagedPush = {
  readonly changes: TopicChanges;
  readonly pushSeqs: Promise<ReadonlyMap<Topic, string>>;
};

type SaveWave = {
  armed: boolean;
  sealed: boolean;
  readonly topicMap: TopicMap | undefined;
  ctx: TopicMapCtx | undefined;
  readonly now: () => number;
  readonly onFinalQuerySent: (() => void) | undefined;
  record: (() => void) | undefined;
  recordOnWrite: (() => void) | undefined;
  staged: StagedPush | undefined;
  readonly prefetched: PrefetchedSlot[];
  readonly unpredictedTables: Set<string>;
  activePrefetchTables: ReadonlySet<string>;
};

const WAVES = new WeakMap<object, SaveWave>();

function waveOf(tx: object): SaveWave | undefined {
  const scope = getRequestReadScope(tx);
  if (scope === undefined) return undefined;
  return WAVES.get(scope);
}

function topicsForEntry(
  entry: TopicMapEntry,
  ctx: TopicMapCtx
): readonly Topic[] | null {
  if (entry.topicsByRow !== undefined) return null;
  try {
    const predicted = entry.topics({}, ctx);
    if (predicted instanceof Promise) {
      void predicted.catch(() => undefined);
      return null;
    }
    if (predicted.length > 0) return predicted;
    if (entry.fallbackTopics !== undefined) {
      return entry.fallbackTopics(ctx).length === 0 ? [] : null;
    }
    return null;
  } catch {
    return null;
  }
}

function compareTopics(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function unionTopics(groups: readonly (readonly Topic[])[]): Topic[] {
  const seen = new Set<Topic>();
  const out: Topic[] = [];
  for (const topics of groups) {
    for (const topic of topics) {
      if (seen.has(topic)) continue;
      seen.add(topic);
      out.push(topic);
    }
  }
  return out.sort(compareTopics);
}

function prefetchedTableTopics(
  wave: SaveWave,
  table: string
): readonly Topic[] | null | undefined {
  const slots = wave.prefetched.filter(
    (slot) => slot.table === table && !slot.invalidated
  );
  if (slots.length === 0) return undefined;
  const groups: (readonly Topic[])[] = [];
  for (const slot of slots) {
    if (slot.resolved === undefined) return null;
    groups.push(slot.resolved);
  }
  return unionTopics(groups);
}

function predictTableTopics(
  table: string,
  entry: TopicMapEntry,
  wave: SaveWave,
  ctx: TopicMapCtx
): readonly Topic[] | null {
  if (wave.unpredictedTables.has(table)) return null;
  const prefetched = prefetchedTableTopics(wave, table);
  if (prefetched !== undefined) return prefetched;
  return topicsForEntry(entry, ctx);
}

function predictChanges(
  tables: readonly string[],
  wave: SaveWave
): TopicChanges | null {
  const { topicMap, ctx } = wave;
  if (topicMap === undefined || ctx === undefined || tables.length === 0) {
    return null;
  }
  let mapped = false;
  const changes = new Map<Topic, Set<string>>();
  for (const table of tables) {
    const entry = topicMap[table];
    if (entry === undefined) continue;
    const topics = predictTableTopics(table, entry, wave, ctx);
    if (topics === null) return null;
    mapped = true;
    for (const topic of topics) {
      const changed = changes.get(topic);
      if (changed === undefined) changes.set(topic, new Set([table]));
      else changed.add(table);
    }
  }
  return mapped ? changes : null;
}

function recordWrittenTable(wave: SaveWave, table: string): void {
  for (const slot of wave.prefetched) {
    if (slot.dependsOnTables.has(table)) slot.invalidated = true;
  }
  if (wave.activePrefetchTables.has(table)) return;
  const entry = wave.topicMap?.[table];
  if (entry === undefined) return;
  if (wave.ctx !== undefined && topicsForEntry(entry, wave.ctx) !== null) {
    return;
  }
  wave.unpredictedTables.add(table);
}

function pendingPrefetchSlots(
  tables: readonly string[],
  wave: SaveWave
): readonly PrefetchedSlot[] {
  if (wave.topicMap === undefined || wave.ctx === undefined) return [];
  const pending: PrefetchedSlot[] = [];
  for (const table of tables) {
    if (wave.unpredictedTables.has(table)) return [];
    if (wave.topicMap[table] === undefined) continue;
    const slots = wave.prefetched.filter(
      (slot) => slot.table === table && !slot.invalidated
    );
    for (const slot of slots) {
      if (slot.resolved === undefined) pending.push(slot);
    }
  }
  return pending;
}

function commitSeal(db: SqlClient, wave: SaveWave): boolean {
  if (!wave.armed || wave.sealed) return false;
  const changes = predictChanges(saveWaveTables(db), wave);
  if (changes === null) return false;
  wave.sealed = true;
  wave.record?.();
  if (changes.size === 0) {
    wave.staged = { changes, pushSeqs: Promise.resolve(new Map()) };
    wave.onFinalQuerySent?.();
    return true;
  }
  const pushSeqs = allocateTopicPushSeqs(db, changes, wave.now, () => {
    wave.onFinalQuerySent?.();
  });
  void pushSeqs.catch(() => undefined);
  wave.staged = { changes, pushSeqs };
  return true;
}

export function openSaveWave(
  db: SqlClient,
  args: {
    readonly topicMap: TopicMap | undefined;
    readonly now: () => number;
    readonly onFinalQuerySent?: () => void;
  }
): void {
  const scope = getRequestReadScope(db);
  if (scope === undefined) return;
  const wave: SaveWave = {
    armed: false,
    sealed: false,
    topicMap: args.topicMap,
    ctx: undefined,
    now: args.now,
    onFinalQuerySent: args.onFinalQuerySent,
    record: undefined,
    recordOnWrite: undefined,
    staged: undefined,
    prefetched: [],
    unpredictedTables: new Set(),
    activePrefetchTables: new Set(),
  };
  WAVES.set(scope, wave);
  bindSaveWaveTableListener(db, (table) => recordWrittenTable(wave, table));
  bindSaveWaveSeal(db, (_tx, pendingWrite) => {
    if (wave.recordOnWrite !== undefined) {
      const record = wave.recordOnWrite;
      wave.recordOnWrite = undefined;
      record();
    }
    if (commitSeal(db, wave) || !wave.armed || wave.sealed) return;
    const waiting = pendingPrefetchSlots(saveWaveTables(db), wave);
    if (waiting.length === 0) {
      if (wave.record !== undefined) {
        const record = wave.record;
        wave.record = undefined;
        record();
      }
      return;
    }
    if (pendingWrite === undefined) return;
    let writeSettled = false;
    void pendingWrite.then(
      () => {
        writeSettled = true;
      },
      () => {
        writeSettled = true;
      }
    );
    void Promise.allSettled(waiting.map((slot) => slot.promise)).then(() => {
      if (writeSettled) return;
      commitSeal(db, wave);
    });
  });
}

export function resetSaveWaveMutation(tx: object): void {
  const wave = waveOf(tx);
  if (wave === undefined) return;
  wave.activePrefetchTables = new Set();
  wave.recordOnWrite = undefined;
}

export function invalidateSaveWavePrefetch(tx: object): void {
  const wave = waveOf(tx);
  if (wave === undefined) return;
  for (const slot of wave.prefetched) slot.invalidated = true;
  wave.activePrefetchTables = new Set();
}

export function prefetchSaveWaveTopics(
  tx: MutationDb,
  entries: readonly TopicPrefetchRow[],
  ctx: TopicMapCtx
): void {
  const wave = waveOf(tx);
  if (wave === undefined || wave.topicMap === undefined) return;
  wave.ctx = ctx;
  wave.activePrefetchTables = new Set(entries.map((entry) => entry.table));
  for (const item of entries) {
    const topicEntry = wave.topicMap[item.table];
    if (topicEntry === undefined) continue;
    const promise = resolveTopicsByRow({
      entry: topicEntry,
      rows: [item.row],
      ctx,
      db: tx,
    }).then((perRow) => perRow[0] ?? []);
    const slot: PrefetchedSlot = {
      table: item.table,
      dependsOnTables: new Set(item.dependsOnTables ?? []),
      match: item.match,
      promise,
      resolved: undefined,
      invalidated: false,
    };
    void promise.then(
      (topics) => {
        slot.resolved = topics;
      },
      () => {
        slot.invalidated = true;
      }
    );
    wave.prefetched.push(slot);
  }
}

export function prefetchedTopicsForRows(
  db: object,
  table: string,
  rows: readonly QueryRow[]
): Promise<readonly (readonly Topic[])[]> | undefined {
  const wave = waveOf(db);
  if (wave === undefined || rows.length === 0) return undefined;
  const candidates = wave.prefetched.filter(
    (slot) => slot.table === table && !slot.invalidated
  );
  if (candidates.length === 0) return undefined;
  const matched: PrefetchedSlot[] = [];
  for (const row of rows) {
    const hit = candidates.find(
      (slot) => slot.match === undefined || slot.match(row)
    );
    if (hit === undefined) return undefined;
    matched.push(hit);
  }
  return Promise.all(
    matched.map((slot) =>
      slot.resolved !== undefined
        ? Promise.resolve(slot.resolved)
        : slot.promise
    )
  );
}

export function armSaveWave(
  tx: object,
  ctx: TopicMapCtx,
  record: () => void
): void {
  const wave = waveOf(tx);
  if (wave === undefined) return;
  wave.armed = true;
  wave.ctx = ctx;
  wave.record = record;
}

export function armSaveWaveRecord(tx: object, record: () => void): void {
  const wave = waveOf(tx);
  if (wave === undefined) return;
  wave.recordOnWrite = record;
}

export function stagedPush(db: object): StagedPush | undefined {
  return waveOf(db)?.staged;
}

export async function retryMutationTransaction<T>(
  db: SqlClient,
  body: (tx: SqlClient) => Promise<T>
): Promise<T> {
  return retryConflictingTransaction(db, body, 'serializable-pipelined-begin');
}
