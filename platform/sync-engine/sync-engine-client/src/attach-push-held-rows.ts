import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { ident } from '@platform/sql-shared/sql';
import { mapSqlPerTable } from '@platform/sql-shared/sql-batches';
import type {
  QueryChannelsCtx,
  QueryContract,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import {
  subscribeTables,
  topicsFromHeldRows,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

function isLiveRow(row: QueryRow): boolean {
  return row['deleted_at'] == null;
}

async function loadLiveRows(
  db: SqlClient,
  tables: readonly string[]
): Promise<Record<string, QueryRow[]>> {
  const valid = tables.filter((table) =>
    /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table)
  );
  const entries = await mapSqlPerTable(valid, async (table) => {
    const rows = await db.query(sql<QueryRow>`
      SELECT * FROM ${ident(table)}
      WHERE deleted_at IS NULL
    `);
    return [table, rows.filter(isLiveRow)] as const;
  });
  const out: Record<string, QueryRow[]> = {};
  for (const [table, live] of entries) {
    if (live.length > 0) out[table] = live;
  }
  return out;
}

function hydratesOf(query: QueryContract | undefined): readonly string[] {
  if (query === undefined || isResultQuery(query)) return [];
  return query.hydrates;
}

function collectSubscribeHydrates(
  active: readonly { readonly name: string }[],
  queryRegistry: QueryRegistry,
  subTables: ReadonlySet<string>
): string[] {
  const tableUnion = new Set<string>();
  for (const sub of active) {
    const query = queryRegistry[sub.name];
    for (const t of hydratesOf(query)) {
      if (subTables.has(t)) tableUnion.add(t);
    }
  }
  return [...tableUnion];
}

function entryTopicsForSub(args: {
  readonly query: QueryContract;
  readonly params: Readonly<Record<string, unknown>>;
  readonly channelsCtx: QueryChannelsCtx;
  readonly defaultEntryChannel:
    | ((params: unknown, ctx: QueryChannelsCtx) => readonly Topic[])
    | undefined;
}): readonly Topic[] {
  if (args.query.entryChannel === false) return [];
  return (
    args.query.entryChannel?.(args.params, args.channelsCtx) ??
    args.defaultEntryChannel?.(args.params, args.channelsCtx) ??
    []
  );
}

function indexHeldTopics(
  tables: readonly string[],
  topicMap: TopicMap,
  held: Readonly<Record<string, QueryRow[]>>,
  ctx: TopicMapCtx
) {
  const byTable = new Map<string, readonly Topic[]>();
  for (const table of tables) {
    const rows = held[table];
    if (rows === undefined) continue;
    byTable.set(
      table,
      topicsFromHeldRows({
        topicMap,
        ctx,
        held,
        liveRowsByTable: { [table]: rows },
        entryTopics: [],
      })
    );
  }
  return byTable;
}

function combinedTopics(
  query: QueryContract,
  entry: readonly Topic[],
  byTable: ReadonlyMap<string, readonly Topic[]>
) {
  const topics = new Set(entry);
  for (const table of hydratesOf(query)) {
    for (const topic of byTable.get(table) ?? []) topics.add(topic);
  }
  return [...topics].sort();
}

export async function deriveScopeRowTopics(args: {
  readonly db: SqlClient;
  readonly queryRegistry: QueryRegistry;
  readonly topicMap: TopicMap | undefined;
  readonly defaultEntryChannel:
    | ((params: unknown, ctx: QueryChannelsCtx) => readonly Topic[])
    | undefined;
  readonly channelsCtx: QueryChannelsCtx;
  readonly active: readonly {
    readonly scope: string;
    readonly name: string;
    readonly params: Readonly<Record<string, unknown>>;
  }[];
}): Promise<Map<string, readonly Topic[]>> {
  const result = new Map<string, readonly Topic[]>();
  if (args.topicMap === undefined) return result;

  const mapCtx: TopicMapCtx = {
    actorId: args.channelsCtx.actorId,
    deviceId: '',
    accountId: null,
    isAnon: false,
  };

  const subTables = subscribeTables(args.topicMap);
  const driving = collectSubscribeHydrates(
    args.active,
    args.queryRegistry,
    subTables
  );
  const allLive =
    driving.length > 0 ? await loadLiveRows(args.db, [...subTables]) : {};

  const byTable = indexHeldTopics(driving, args.topicMap, allLive, mapCtx);
  for (const sub of args.active) {
    const query = args.queryRegistry[sub.name];
    if (query === undefined) {
      result.set(sub.scope, []);
      continue;
    }
    result.set(
      sub.scope,
      combinedTopics(
        query,
        entryTopicsForSub({
          query,
          params: sub.params,
          channelsCtx: args.channelsCtx,
          defaultEntryChannel: args.defaultEntryChannel,
        }),
        byTable
      )
    );
  }
  return result;
}
