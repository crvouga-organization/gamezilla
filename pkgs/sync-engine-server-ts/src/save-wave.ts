import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import {
  bindSaveWaveSeal,
  saveWaveTables,
} from '@pkgs/sync-engine-shared-ts/save-confirm-wave';
import type {
  TopicMap,
  TopicMapCtx,
  TopicMapEntry,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';

type SaveWave = {
  armed: boolean;
  sealed: boolean;
  readonly topicMap: TopicMap | undefined;
  ctx: TopicMapCtx | undefined;
  readonly now: () => number;
  readonly onFinalQuerySent: (() => void) | undefined;
  record: (() => void) | undefined;
  seq: Promise<ReadonlyMap<Topic, string>> | undefined;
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
    return predicted.length === 0 ? null : predicted;
  } catch {
    return null;
  }
}

function compareTopics(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function unionTopics(groups: readonly (readonly Topic[])[]): Topic[] | null {
  const seen = new Set<Topic>();
  const out: Topic[] = [];
  for (const topics of groups) {
    for (const topic of topics) {
      if (seen.has(topic)) continue;
      seen.add(topic);
      out.push(topic);
    }
  }
  if (out.length === 0) return null;
  return out.sort(compareTopics);
}

function predictTopics(
  tables: readonly string[],
  topicMap: TopicMap | undefined,
  ctx: TopicMapCtx | undefined
): Topic[] | null {
  if (topicMap === undefined || ctx === undefined || tables.length === 0) {
    return null;
  }
  const groups: Topic[][] = [];
  for (const table of tables) {
    const entry = topicMap[table];
    if (entry === undefined) continue;
    const topics = topicsForEntry(entry, ctx);
    if (topics === null) return null;
    groups.push([...topics]);
  }
  return unionTopics(groups);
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
    seq: undefined,
  };
  WAVES.set(scope, wave);
  bindSaveWaveSeal(db, () => {
    if (!wave.armed || wave.sealed) return;
    const topics = predictTopics(saveWaveTables(db), wave.topicMap, wave.ctx);
    if (topics === null) return;
    wave.sealed = true;
    wave.record?.();
    wave.seq = allocateTopicPushSeqs(db, topics, wave.now, () => {
      wave.onFinalQuerySent?.();
    });
  });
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

export function stagedTopicPushSeqs(
  db: object
): Promise<ReadonlyMap<Topic, string>> | undefined {
  const wave = waveOf(db);
  if (wave === undefined || !wave.sealed || wave.seq === undefined) {
    return undefined;
  }
  return wave.seq;
}
