import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import type {
  QueryChannelsCtx,
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import {
  subscribeTables,
  type TopicMap,
  topicsFromHeldRows,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { FollowedList } from '@platform/sync-engine-snapshots-client/list-positions';
import type { AttachPushOptions } from './push-subscriptions';
import type { ActiveSubscription } from './subscription-runtime';

export type TableTopics = ReadonlyMap<string, readonly Topic[]>;

async function loadLiveRows(db: SqlClient, tables: ReadonlySet<string>) {
  const valid = [...tables].filter((table) =>
    /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)
  );
  const entries = await mapSqlPerTable(valid, async (table) => {
    const rows = await db.query(sql<QueryRow>`
      SELECT * FROM ${ident(table)} WHERE deleted_at IS NULL
    `);
    return [table, rows.filter((row) => row['deleted_at'] == null)] as const;
  });
  const held: Record<string, QueryRow[]> = {};
  for (const [table, live] of entries) {
    if (live.length > 0) held[table] = live;
  }
  return held;
}

export async function readHeldTopics(
  db: SqlClient,
  topicMap: TopicMap,
  actorId: string,
  {
    driving,
    sources,
  }: {
    readonly driving: readonly string[];
    readonly sources: ReadonlySet<string>;
  }
): Promise<TableTopics> {
  const byTable = new Map<string, readonly Topic[]>();
  if (driving.length === 0) return byTable;
  const held = await loadLiveRows(db, sources);
  const ctx = { actorId, deviceId: '', accountId: null, isAnon: false };
  for (const table of driving) {
    byTable.set(
      table,
      topicsFromHeldRows({
        topicMap,
        ctx,
        held,
        liveRowsByTable: { [table]: held[table] ?? [] },
        entryTopics: [],
      })
    );
  }
  return byTable;
}

export async function hasPendingMutations(db: SqlClient): Promise<boolean> {
  const rows = await db.query(sql<{ present: number }>`
    SELECT 1 AS present FROM sync_engine_mutations
    WHERE deleted_at IS NULL AND waits_until IS NULL LIMIT 1
  `);
  return rows.length > 0;
}

function hydratesOf(query: QueryContract | undefined): readonly string[] {
  if (query === undefined || isResultQuery(query)) return [];
  return query.hydrates;
}

export function collectSubscribeHydrates(
  active: readonly ActiveSubscription[],
  queryRegistry: QueryRegistry,
  subTables: ReadonlySet<string>
): string[] {
  const tableUnion = new Set<string>();
  for (const sub of active) {
    for (const t of hydratesOf(queryRegistry[sub.name])) {
      if (subTables.has(t)) tableUnion.add(t);
    }
  }
  return [...tableUnion];
}

type Channels = {
  readonly queryRegistry: QueryRegistry;
  readonly defaultEntryChannel?: AttachPushOptions['defaultEntryChannel'];
};

function entryTopics(
  options: Channels,
  sub: ActiveSubscription,
  ctx: QueryChannelsCtx
): readonly Topic[] {
  const query = options.queryRegistry[sub.name];
  if (query?.entryChannel === false) return [];
  return (
    query?.entryChannel?.(sub.params, ctx) ??
    options.defaultEntryChannel?.(sub.params, ctx) ??
    []
  );
}

export async function deriveScopeRowTopics(
  args: Channels & {
    readonly db: SqlClient;
    readonly topicMap: TopicMap | undefined;
    readonly channelsCtx: QueryChannelsCtx;
    readonly active: readonly ActiveSubscription[];
  }
): Promise<Map<string, readonly Topic[]>> {
  const result = new Map<string, readonly Topic[]>();
  if (args.topicMap === undefined) return result;
  const tables = subscribeTables(args.topicMap);
  const driving = collectSubscribeHydrates(
    args.active,
    args.queryRegistry,
    tables
  );
  const byTable = await readHeldTopics(
    args.db,
    args.topicMap,
    args.channelsCtx.actorId,
    { driving, sources: tables }
  );
  for (const sub of args.active) {
    const query = args.queryRegistry[sub.name];
    const topics = new Set(
      query ? entryTopics(args, sub, args.channelsCtx) : []
    );
    for (const table of hydratesOf(query)) {
      for (const topic of byTable.get(table) ?? []) topics.add(topic);
    }
    result.set(sub.scope, [...topics].sort());
  }
  return result;
}

function alsoChangingWith(query: QueryContract | undefined): readonly Topic[] {
  return query === undefined || isResultQuery(query)
    ? []
    : (query.changesAlsoWith ?? []);
}

function topicsFollowed(
  options: TopicPlanOptions,
  sub: ActiveSubscription,
  ctx: QueryChannelsCtx,
  byTable: TableTopics
): ReadonlySet<Topic> {
  const query = options.queryRegistry[sub.name];
  return new Set([
    ...entryTopics(options, sub, ctx),
    ...alsoChangingWith(query),
    ...hydratesOf(query).flatMap((table) => byTable.get(table) ?? []),
  ]);
}

export function topicsDeciding(
  query: QueryContract | undefined,
  topics: ReadonlySet<Topic>,
  actorId: string
): ReadonlySet<Topic> {
  if (query === undefined || isResultQuery(query)) return topics;
  return query.changesWith === 'owner'
    ? new Set([ownerTopic(actorId), ...alsoChangingWith(query)])
    : topics;
}

type TopicPlanOptions = Pick<
  AttachPushOptions,
  'queryRegistry' | 'defaultEntryChannel' | 'canSubscribe'
>;

export function planTopics(
  options: TopicPlanOptions,
  active: readonly ActiveSubscription[],
  ctx: QueryChannelsCtx,
  byTable: TableTopics
) {
  const desired = new Map<Topic, Set<string>>();
  const listening = new Set<string>();
  const missing = new Set<string>();
  const grantedBy = new Map<Topic, Set<string>>();
  const followed = new Map<string, FollowedList>();
  for (const [table, topics] of byTable) {
    for (const topic of topics)
      grantedBy.set(topic, (grantedBy.get(topic) ?? new Set()).add(table));
  }
  const add = (topic: Topic, scope: string) => {
    let scopes = desired.get(topic);
    if (!scopes) {
      if (options.canSubscribe?.(topic, ctx) === false) {
        missing.add(scope);
        return;
      }
      scopes = new Set();
      desired.set(topic, scopes);
    }
    scopes.add(scope);
    listening.add(scope);
  };
  for (const sub of active) {
    const wanted = topicsFollowed(options, sub, ctx, byTable);
    for (const topic of wanted) add(topic, sub.scope);
    const topics = new Set([...wanted].filter((topic) => desired.has(topic)));
    const query = options.queryRegistry[sub.name];
    if (query?.entryChannel === false) missing.add(sub.scope);
    followed.set(sub.scope, {
      name: sub.name,
      topics: topicsDeciding(query, topics, ctx.actorId),
    });
  }
  const covered = new Set(
    [...listening].filter((scope) => !missing.has(scope))
  );
  return { desired, covered, grantedBy, followed };
}

export type TopicPlan = ReturnType<typeof planTopics>;
