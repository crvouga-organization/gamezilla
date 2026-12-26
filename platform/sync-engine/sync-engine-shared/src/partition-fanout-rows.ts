import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';

import type { MutationDb } from './mutations-types';
import type {
  CompanionFanoutRows,
  TopicMap,
  TopicMapCtx,
  TopicMapEntry,
} from './topic-map';
import { resolveTopicsByRow } from './topic-map';
import type { QueryRow } from './v2';

type TopicRowBag = Map<Topic, Record<string, QueryRow[]>>;

function appendRowToTopic(
  out: TopicRowBag,
  topic: Topic,
  table: string,
  row: QueryRow
): void {
  let bag = out.get(topic);
  if (bag === undefined) {
    bag = {};
    out.set(topic, bag);
  }
  const list = bag[table];
  if (list === undefined) {
    bag[table] = [row];
    return;
  }
  list.push(row);
}

function appendUniqueRowToTopic(
  out: TopicRowBag,
  topic: Topic,
  table: string,
  row: QueryRow
): void {
  const existing = out.get(topic)?.[table];
  const rowId = row['id'];
  if (
    existing !== undefined &&
    rowId !== undefined &&
    existing.some((candidate) => candidate['id'] === rowId)
  ) {
    return;
  }
  appendRowToTopic(out, topic, table, row);
}

function mergeCompanionRows(
  out: TopicRowBag,
  companions: CompanionFanoutRows
): void {
  for (const [topic, tables] of companions) {
    for (const [table, rows] of Object.entries(tables)) {
      for (const row of rows) {
        appendUniqueRowToTopic(out, topic, table, row);
      }
    }
  }
}

export async function appendCompanionFanoutRows(args: {
  readonly entries: readonly {
    readonly entry: TopicMapEntry;
    readonly rows: readonly QueryRow[];
  }[];
  readonly out: TopicRowBag;
  readonly ctx: TopicMapCtx;
  readonly db?: MutationDb;
}): Promise<void> {
  const { db } = args;
  if (db === undefined) return;
  const hooks = args.entries.flatMap(({ entry, rows }) => {
    const companionRows = entry.rowImage?.companionRows;
    if (companionRows === undefined || rows.length === 0) return [];
    return [{ companionRows, rows }];
  });
  if (hooks.length === 0) return;
  const extras = await Promise.all(
    hooks.map(({ companionRows, rows }) =>
      companionRows({ rows, ctx: args.ctx, db })
    )
  );
  for (const extra of extras) mergeCompanionRows(args.out, extra);
}

function addRowToTopics(
  out: TopicRowBag,
  table: string,
  row: QueryRow,
  topics: readonly Topic[]
): void {
  const seen = new Set<Topic>();
  for (const topic of topics) {
    if (seen.has(topic)) continue;
    seen.add(topic);
    appendRowToTopic(out, topic, table, row);
  }
}

export async function partitionFanoutRowsByTopic(args: {
  readonly restrictCompanionsToPrimaryTopics?: boolean;
  readonly topicMap: TopicMap;
  readonly ctx: TopicMapCtx;
  readonly rows: Readonly<Record<string, readonly QueryRow[]>>;
  readonly db?: MutationDb;
}): Promise<Map<Topic, Record<string, QueryRow[]>>> {
  const entries = Object.entries(args.rows).flatMap(([table, tableRows]) => {
    const entry = args.topicMap[table];
    return entry === undefined ? [] : [{ table, tableRows, entry }];
  });
  const resolved = await Promise.all(
    entries.map(({ entry, tableRows }) =>
      resolveTopicsByRow({
        entry,
        rows: tableRows,
        ctx: args.ctx,
        ...(args.db === undefined ? {} : { db: args.db }),
      })
    )
  );
  const out: TopicRowBag = new Map();
  for (const [entryIndex, { table, tableRows }] of entries.entries()) {
    const topics = present(resolved[entryIndex], 'table topics');
    for (const [index, row] of tableRows.entries())
      addRowToTopics(out, table, row, present(topics[index], 'row topics'));
  }
  const primary = args.restrictCompanionsToPrimaryTopics
    ? new Set(out.keys())
    : undefined;
  if (primary?.size === 0) return out;
  await appendCompanionFanoutRows({
    entries: entries.map(({ entry, tableRows }) => ({
      entry,
      rows: tableRows,
    })),
    out,
    ctx: args.ctx,
    ...(args.db === undefined ? {} : { db: args.db }),
  });
  if (primary) {
    for (const topic of out.keys()) if (!primary.has(topic)) out.delete(topic);
  }
  return out;
}
