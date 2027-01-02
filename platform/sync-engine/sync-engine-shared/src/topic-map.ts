import type { Topic } from '@platform/pubsub-shared/topic';

import type { MutationDb } from './mutations-types';
import { SYNC_ENGINE_WRITE_REJECTIONS } from './tables';
import type { QueryRow } from './v2';
import type { WriteCaptureSnapshot } from './write-capture';

export type TopicMapCtx = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

export type CompanionFanoutRows = ReadonlyMap<
  Topic,
  Readonly<Record<string, readonly QueryRow[]>>
>;

type TopicMapRowImageGuard = {
  readonly publish?: (row: QueryRow, ctx: TopicMapCtx) => boolean;
  readonly project?: (
    row: QueryRow,
    ctx: TopicMapCtx,
    rows: Readonly<Record<string, readonly QueryRow[]>>
  ) => QueryRow | null;
  readonly companionRows?: (args: {
    readonly rows: readonly QueryRow[];
    readonly ctx: TopicMapCtx;
    readonly db: MutationDb;
  }) => Promise<CompanionFanoutRows> | CompanionFanoutRows;
};

export type HeldRows = Readonly<Record<string, readonly QueryRow[]>>;

export type TopicMapEntry = {
  readonly topics: (
    row: QueryRow,
    ctx: TopicMapCtx,
    db?: MutationDb
  ) => readonly Topic[] | Promise<readonly Topic[]>;
  readonly topicsByRow?: (
    rows: readonly QueryRow[],
    ctx: TopicMapCtx,
    db?: MutationDb
  ) => readonly (readonly Topic[])[] | Promise<readonly (readonly Topic[])[]>;
  readonly subscribeTopics?: (
    row: QueryRow,
    ctx: TopicMapCtx,
    held: HeldRows
  ) => readonly Topic[];
  readonly subscribeTopicsForRows?: (
    rows: readonly QueryRow[],
    ctx: TopicMapCtx,
    held: HeldRows
  ) => readonly Topic[];
  readonly fallbackTopics?: (ctx: TopicMapCtx) => readonly Topic[];
  readonly reachesBehindBookmarks?: (
    row: QueryRow,
    ctx?: { readonly nowMs: number }
  ) => boolean;
  readonly rowImage?: TopicMapRowImageGuard;
};

export const SERVER_PRIVATE: TopicMapEntry = Object.freeze({
  topics: () => [],
  fallbackTopics: () => [],
  rowImage: { publish: () => false },
});

export function skipRowCapture(entry: TopicMapEntry | undefined): boolean {
  return entry === undefined || entry === SERVER_PRIVATE;
}

export type TopicMap = Readonly<Record<string, TopicMapEntry>>;

export function defineTopicMap(map: TopicMap): TopicMap {
  return map;
}

export function subscribeTables(topicMap: TopicMap): ReadonlySet<string> {
  const out = new Set<string>();
  for (const [table, entry] of Object.entries(topicMap)) {
    if (entry.subscribeTopics || entry.subscribeTopicsForRows) out.add(table);
  }
  return out;
}

export function topicMapCtxFromEnv(env: TopicMapCtx): TopicMapCtx {
  return {
    actorId: env.actorId,
    deviceId: env.deviceId,
    accountId: env.accountId,
    isAnon: env.isAnon,
  };
}

export async function resolveTopicsByRow(args: {
  readonly entry: TopicMapEntry;
  readonly rows: readonly QueryRow[];
  readonly ctx: TopicMapCtx;
  readonly db?: MutationDb;
}): Promise<readonly (readonly Topic[])[]> {
  if (args.rows.length === 0) return [];
  if (args.entry.topicsByRow !== undefined) {
    const topics = await args.entry.topicsByRow(args.rows, args.ctx, args.db);
    if (topics.length !== args.rows.length)
      throw new Error('topic-map: batch destinations must match the row count');
    return topics;
  }
  const topics: (readonly Topic[])[] = [];
  for (const row of args.rows)
    topics.push(await args.entry.topics(row, args.ctx, args.db));
  return topics;
}

export async function topicsFromWriteCapture(args: {
  readonly topicMap: TopicMap;
  readonly capture: WriteCaptureSnapshot;
  readonly ctx: TopicMapCtx;
  readonly db?: MutationDb;
}): Promise<Topic[]> {
  const seen = new Set<Topic>();
  const out: Topic[] = [];
  const add = (topics: readonly Topic[]) => {
    for (const t of topics) {
      if (seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
  };

  const resolved = await Promise.all(
    args.capture.tables.map(
      async (table): Promise<readonly (readonly Topic[])[]> => {
        const entry = args.topicMap[table];
        if (entry === undefined) return [];
        const images = args.capture.images[table] ?? [];
        if (images.length > 0) {
          return resolveTopicsByRow({
            entry,
            rows: images,
            ctx: args.ctx,
            ...(args.db === undefined ? {} : { db: args.db }),
          });
        }
        if (entry.fallbackTopics !== undefined) {
          return [entry.fallbackTopics(args.ctx)];
        }
        return [];
      }
    )
  );
  for (const tableTopics of resolved) {
    for (const topics of tableTopics) add(topics);
  }

  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function collectSubscriptionTopics(
  entry: Pick<TopicMapEntry, 'subscribeTopics' | 'subscribeTopicsForRows'>,
  {
    rows,
    ctx,
    held,
  }: {
    readonly rows: readonly QueryRow[];
    readonly ctx: TopicMapCtx;
    readonly held: HeldRows;
  },
  add: (topics: readonly Topic[]) => void
): void {
  if (!rows.length) return;
  if (entry.subscribeTopicsForRows)
    return add(entry.subscribeTopicsForRows(rows, ctx, held));
  if (entry.subscribeTopics) {
    for (const row of rows) add(entry.subscribeTopics(row, ctx, held));
  }
}

export function topicsFromHeldRows(args: {
  readonly topicMap: TopicMap;
  readonly liveRowsByTable: HeldRows;
  readonly held?: HeldRows;
  readonly entryTopics: readonly Topic[];
  readonly ctx: TopicMapCtx;
}): Topic[] {
  const held = args.held ?? args.liveRowsByTable;
  const seen = new Set<Topic>();
  const out: Topic[] = [];
  const add = (topics: readonly Topic[]) => {
    for (const t of topics) {
      if (seen.has(t)) continue;
      seen.add(t);
      out.push(t);
    }
  };
  add(args.entryTopics);
  for (const [table, rows] of Object.entries(args.liveRowsByTable)) {
    const entry = args.topicMap[table];
    if (entry)
      collectSubscriptionTopics(entry, { rows, ctx: args.ctx, held }, add);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const FRAMEWORK_TOPIC_MAP = defineTopicMap({
  [SYNC_ENGINE_WRITE_REJECTIONS]: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
});

export function withFrameworkTopicMap(map?: TopicMap): TopicMap | undefined {
  if (map === undefined) return FRAMEWORK_TOPIC_MAP;
  return { ...FRAMEWORK_TOPIC_MAP, ...map };
}
