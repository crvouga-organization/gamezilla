import type { Topic } from '@platform/pubsub-shared/topic';
import {
  isResultQuery,
  type QueryChannelsCtx,
  type QueryContract,
  type QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import type { PushMessage, QueryRow } from '@platform/sync-engine-shared/v2';
import type { RowsByTable } from '@platform/sync-engine-snapshots-client/list-positions';
import {
  mayRead,
  standsAlone,
} from '@platform/sync-engine-snapshots-client/query-statements';
import type { PushSubscriptions } from './push-subscriptions';

type Rows = RowsByTable<QueryRow>;

type Pushed = Pick<PushMessage, 'tables' | 'rows'>;

function pushedTables(payload: Pushed): readonly string[] | null {
  const tables = new Set([
    ...(payload.tables ?? []),
    ...Object.keys(payload.rows ?? {}),
  ]);
  return tables.size === 0 ? null : [...tables];
}

function isRead(
  query: QueryContract,
  tables: readonly string[] | null,
  sources: readonly string[] | null
): boolean {
  return tables === null || mayRead(query, new Set(tables), sources);
}

export function noteHeard(
  bag: PushSubscriptions,
  topic: Topic,
  payload: PushMessage
): void {
  const { runtime, queryRegistry } = bag.options;
  const { checks } = runtime;
  const tables = pushedTables(payload);
  checks.somethingHappened();
  let isMissing: boolean;
  if (payload.coversFromPushSeq !== undefined) {
    isMissing = checks.positions.hear(
      topic,
      payload.coversFromPushSeq
    ).isMissing;
    checks.positions.hear(topic, payload.pushSeq);
  } else {
    isMissing = checks.positions.hear(topic, payload.pushSeq).isMissing;
  }
  if (isMissing) checks.checkSoon();
  checks.positions.pass(
    topic,
    payload.pushSeq,
    ({ scope, name }) => {
      const query = queryRegistry[name];
      return (
        query === undefined || isRead(query, tables, runtime.sourcesOf(scope))
      );
    },
    payload.coversFromPushSeq
  );
}

function askedAtOnceFor(
  query: QueryDef,
  tables: readonly string[] | null
): readonly string[] | null {
  const { noticesLater } = query;
  if (tables === null || noticesLater === undefined) return tables;
  return tables.filter((table) => !noticesLater.includes(table));
}

function getsEveryRow(
  query: QueryContract,
  tables: readonly string[] | null,
  rows: Rows
): boolean {
  if (isResultQuery(query) || tables === null) return false;
  return tables.every((table) => {
    if (!isRead(query, [table], null)) return true;
    return query.hydrates.includes(table) && rows[table] !== undefined;
  });
}

function showsMoreThan(
  { bringsOthers: decides = {} }: QueryDef,
  rows: Rows,
  ctx: QueryChannelsCtx
): boolean {
  return Object.entries(decides).some(([table, isDecisive]) =>
    (rows[table] ?? []).some((row) => isDecisive(row, ctx))
  );
}

export type Reach = 'untouched' | 'later' | 'fed' | 'lacking';

export function reachOf(
  query: QueryDef,
  payload: Pushed,
  ctx: QueryChannelsCtx
): Reach {
  const pushed = pushedTables(payload);
  if (!isRead(query, pushed, null)) return 'untouched';
  const tables = askedAtOnceFor(query, pushed);
  if (!isRead(query, tables, null)) return 'later';
  const rows = payload.rows ?? {};
  return getsEveryRow(query, tables, rows) && !showsMoreThan(query, rows, ctx)
    ? 'fed'
    : 'lacking';
}

export type ReachedLists = {
  readonly fed: readonly string[];
  readonly lacking: readonly string[];
};

export function listsReached(
  bag: PushSubscriptions,
  topicScopes: ReadonlySet<string>,
  payload: PushMessage,
  pushTopic: Topic
): ReachedLists {
  const { runtime, queryRegistry, getChannelsCtx } = bag.options;
  const ctx = { ...getChannelsCtx(), pushTopic };
  const fed: string[] = [];
  const lacking: string[] = [];
  for (const { scope, name } of runtime.listActive()) {
    const query = queryRegistry[name];
    if (query === undefined || !topicScopes.has(scope)) continue;
    if (isResultQuery(query)) continue;
    const reach = reachOf(query, payload, ctx);
    if (reach === 'fed') fed.push(scope);
    if (reach === 'lacking') lacking.push(scope);
  }
  return { fed, lacking };
}

export function rowsNotSavedLater(
  bag: PushSubscriptions,
  topic: Topic,
  payload: PushMessage
): Rows {
  const { positions } = bag.options.runtime.checks;
  const kept: Record<string, readonly QueryRow[]> = {};
  for (const [table, rows] of Object.entries(payload.rows ?? {})) {
    const own = rows.filter(
      (row) =>
        !positions.isOwedLater(topic, payload.pushSeq, { table, id: row['id'] })
    );
    if (own.length > 0) kept[table] = own;
  }
  return kept;
}

export function noteApplied(
  bag: PushSubscriptions,
  topic: Topic,
  change: {
    readonly number: string;
    readonly coversFrom?: string | undefined;
    readonly saves: number;
    readonly rows: Rows;
    readonly shownIn: readonly string[];
  }
): void {
  const { runtime, queryRegistry } = bag.options;
  const names = new Map(
    runtime.listActive().map(({ scope, name }) => [scope, name])
  );
  bag.images.remember(topic, change.number, change.rows);
  runtime.checks.positions.applied({
    ...change,
    topic,
    isComplete: (scope) => {
      const query = queryRegistry[names.get(scope) ?? ''];
      return query !== undefined && !isResultQuery(query) && standsAlone(query);
    },
  });
}
