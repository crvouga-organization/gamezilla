import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import type {
  MutationDb,
  TopicPrefetchRow,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  bindSaveWaveSeal,
  bindSaveWaveTableListener,
  saveWaveTables,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import {
  resolveTopicsByRow,
  type TopicMap,
  type TopicMapCtx,
  type TopicMapEntry,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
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

type SaveWave = {
  armed: boolean;
  sealed: boolean;
  readonly topicMap: TopicMap | undefined;
  ctx: TopicMapCtx | undefined;
  readonly now: () => number;
  readonly onFinalQuerySent: (() => void) | undefined;
  record: (() => void) | undefined;
  recordOnWrite: (() => void) | undefined;
  seq: Promise<ReadonlyMap<Topic, string>> | undefined;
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

function predictTopics(
  tables: readonly string[],
  wave: SaveWave
): Topic[] | null {
  const { topicMap, ctx } = wave;
  if (topicMap === undefined || ctx === undefined || tables.length === 0) {
    return null;
  }
  const groups: (readonly Topic[])[] = [];
  for (const table of tables) {
    const entry = topicMap[table];
    if (entry === undefined) continue;
    const topics = predictTableTopics(table, entry, wave, ctx);
    if (topics === null) return null;
    groups.push(topics);
  }
  return groups.length === 0 ? null : unionTopics(groups);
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
  const topics = predictTopics(saveWaveTables(db), wave);
  if (topics === null) return false;
  wave.sealed = true;
  wave.record?.();
  if (topics.length === 0) {
    wave.seq = Promise.resolve(new Map<Topic, string>());
    wave.onFinalQuerySent?.();
    return true;
  }
  wave.seq = allocateTopicPushSeqs(db, topics, wave.now, () => {
    wave.onFinalQuerySent?.();
  });
  void wave.seq.catch(() => undefined);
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
    seq: undefined,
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
    if (pendingWrite === undefined) return;
    const waiting = pendingPrefetchSlots(saveWaveTables(db), wave);
    if (waiting.length === 0) return;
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

export function stagedTopicPushSeqs(
  db: object
): Promise<ReadonlyMap<Topic, string>> | undefined {
  const wave = waveOf(db);
  if (wave === undefined || !wave.sealed || wave.seq === undefined) {
    return undefined;
  }
  return wave.seq;
}
