import { present } from '@platform/assert-shared/present';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { BEHIND_BOOKMARKS } from '@platform/sync-engine-shared/bookmark';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import {
  ownerTopic,
  type TopicChanges,
  unannouncedChanges,
} from '@platform/sync-engine-shared/owner-changes';
import { appendCompanionFanoutRows } from '@platform/sync-engine-shared/partition-fanout-rows';
import {
  filterPublishableImages,
  NOTIFY_ONLY,
  projectPublishableImages,
} from '@platform/sync-engine-shared/row-image-guard';
import {
  fanoutRowsForCapture,
  fanoutRowsWithinCap,
  mergeAffectedRows,
} from '@platform/sync-engine-shared/select-fanout-rows';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import {
  resolveTopicsByRow,
  skipRowCapture,
  topicMapCtxFromEnv,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';
import { prefetchedTopicsForRows, stagedPush } from './save-wave';

function byIdFor(
  imagesByTable: Map<string, Map<string, QueryRow>>,
  table: string
): Map<string, QueryRow> {
  const existing = imagesByTable.get(table);
  if (existing !== undefined) return existing;
  const byId = new Map<string, QueryRow>();
  imagesByTable.set(table, byId);
  return byId;
}

function rememberImage(byId: Map<string, QueryRow>, row: QueryRow): void {
  const id = String(row['id'] ?? '');
  if (id.length > 0) byId.set(id, { ...row });
}

function rememberImages(
  imagesByTable: Map<string, Map<string, QueryRow>>,
  images: WriteCaptureSnapshot['images']
): void {
  for (const [table, rows] of Object.entries(images)) {
    const byId = byIdFor(imagesByTable, table);
    for (const row of rows) rememberImage(byId, row);
  }
}

function mergeCaptures(
  captures: readonly WriteCaptureSnapshot[]
): WriteCaptureSnapshot {
  const tables = new Set<string>();
  const imagesByTable = new Map<string, Map<string, QueryRow>>();
  for (const capture of captures) {
    for (const table of capture.tables) tables.add(table);
    rememberImages(imagesByTable, capture.images);
  }
  const images: Record<string, QueryRow[]> = {};
  for (const [table, rows] of imagesByTable) images[table] = [...rows.values()];
  return {
    tables: [...tables].sort(),
    ids: mergeAffectedRows(captures.map((capture) => capture.ids)),
    images,
  };
}

function scopeCaptureToTopicMap(
  capture: WriteCaptureSnapshot,
  topicMap: TopicMap | undefined
): WriteCaptureSnapshot {
  if (topicMap === undefined) return capture;
  const tables = capture.tables.filter((table) => {
    const entry = topicMap[table];
    return !skipRowCapture(entry) && entry?.rowImage !== NOTIFY_ONLY;
  });
  const ids: Record<string, readonly string[]> = {};
  const images: Record<string, readonly QueryRow[]> = {};
  for (const table of tables) {
    const tableIds = capture.ids[table];
    if (tableIds !== undefined) ids[table] = tableIds;
    const tableImages = capture.images[table];
    if (tableImages !== undefined) images[table] = tableImages;
  }
  return { tables, ids, images };
}

function filterPublishableTopics(
  partitioned: ReadonlyMap<Topic, Record<string, QueryRow[]>>,
  topicMap: TopicMap,
  ctx: TopicMapCtx
): Map<Topic, Record<string, QueryRow[]>> {
  const publishable = new Map<Topic, Record<string, QueryRow[]>>();
  for (const [topic, topicRows] of partitioned) {
    const projected = projectPublishableImages(topicRows, topicMap, ctx);
    if (projected !== null && fanoutRowsWithinCap(projected)) {
      publishable.set(topic, projected);
    }
  }
  return publishable;
}

function appendTopicRow(
  out: Map<Topic, Record<string, QueryRow[]>>,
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

type ResolvedTableTopics = {
  readonly table: string;
  readonly entry: TopicMap[string];
  readonly rows: readonly QueryRow[];
  readonly perRow: readonly (readonly Topic[])[];
};

function recordChange(
  changes: Map<Topic, Set<string>>,
  topic: Topic,
  table: string
): void {
  const tables = changes.get(topic);
  if (tables === undefined) changes.set(topic, new Set([table]));
  else tables.add(table);
}

function recordRowTopics(args: {
  readonly table: string;
  readonly row: QueryRow;
  readonly rowTopics: readonly Topic[];
  readonly recordTopics: boolean;
  readonly recordFanout: boolean;
  readonly isBehindBookmarks: boolean;
  readonly changes: Map<Topic, Set<string>>;
  readonly partitioned: Map<Topic, Record<string, QueryRow[]>>;
}): void {
  const seen = new Set<Topic>();
  for (const topic of args.rowTopics) {
    if (seen.has(topic)) continue;
    seen.add(topic);
    if (args.recordTopics) recordChange(args.changes, topic, args.table);
    if (args.isBehindBookmarks)
      recordChange(args.changes, topic, BEHIND_BOOKMARKS);
    if (args.recordFanout) {
      appendTopicRow(args.partitioned, topic, args.table, args.row);
    }
  }
}

function collectTopicsAndFanout(args: {
  readonly resolved: readonly ResolvedTableTopics[];
  readonly capture: WriteCaptureSnapshot;
  readonly fanoutRows: Readonly<Record<string, QueryRow[]>> | undefined;
  readonly ctx: TopicMapCtx;
  readonly nowMs?: number | undefined;
}) {
  const changes = new Map<Topic, Set<string>>();
  const partitioned = new Map<Topic, Record<string, QueryRow[]>>();
  for (const { table, entry, rows, perRow } of args.resolved) {
    const hasImages = (args.capture.images[table]?.length ?? 0) > 0;
    if (!hasImages && entry.fallbackTopics !== undefined) {
      for (const topic of entry.fallbackTopics(args.ctx))
        recordChange(changes, topic, table);
    }
    const recordTopics = hasImages || entry.fallbackTopics === undefined;
    const recordFanout = args.fanoutRows?.[table] !== undefined;
    for (const [rowIndex, row] of rows.entries()) {
      recordRowTopics({
        table,
        row,
        rowTopics: present(perRow[rowIndex], 'resolved row topics'),
        recordTopics,
        recordFanout,
        isBehindBookmarks:
          args.nowMs === undefined
            ? entry.reachesBehindBookmarks?.(row) === true
            : entry.reachesBehindBookmarks?.(row, { nowMs: args.nowMs }) ===
              true,
        changes,
        partitioned,
      });
    }
  }
  return { changes, partitioned };
}

async function resolveTopicsAndFanout(args: {
  readonly db: SqlClient;
  readonly capture: WriteCaptureSnapshot;
  readonly topicMap: TopicMap;
  readonly ctx: TopicMapCtx;
  readonly rowImageFanout: boolean;
  readonly nowMs?: number | undefined;
}) {
  const { db, capture, topicMap, ctx, rowImageFanout } = args;
  const fanoutRows = rowImageFanout
    ? await fanoutRowsForCapture(db, scopeCaptureToTopicMap(capture, topicMap))
    : undefined;
  const tableEntries = capture.tables.flatMap((table) => {
    const entry = topicMap[table];
    if (entry === undefined) return [];
    const rows = fanoutRows?.[table] ?? capture.images[table] ?? [];
    return [{ table, entry, rows }];
  });
  const resolved = await Promise.all(
    tableEntries.map(async ({ table, entry, rows }) => {
      const prefetched = prefetchedTopicsForRows(db, table, rows);
      return {
        table,
        entry,
        rows,
        perRow:
          rows.length === 0
            ? []
            : prefetched !== undefined
              ? await prefetched
              : await resolveTopicsByRow({ entry, rows, ctx, db }),
      };
    })
  );
  const { changes, partitioned } = collectTopicsAndFanout({
    resolved,
    capture,
    fanoutRows,
    ctx,
    nowMs: args.nowMs,
  });
  if (fanoutRows !== undefined) {
    await appendCompanionFanoutRows({
      entries: tableEntries.filter(
        ({ table }) => fanoutRows[table] !== undefined
      ),
      out: partitioned,
      ctx,
      db,
    });
  }
  const rowsByTopic =
    fanoutRows === undefined
      ? undefined
      : filterPublishableTopics(partitioned, topicMap, ctx);
  return {
    changes,
    ...(rowsByTopic !== undefined && rowsByTopic.size > 0
      ? { rowsByTopic }
      : {}),
  };
}

async function resolveUnmappedFanout(args: {
  readonly db: SqlClient;
  readonly capture: WriteCaptureSnapshot;
  readonly ctx: TopicMapCtx;
  readonly rowImageFanout: boolean;
}) {
  if (!args.rowImageFanout) return {};
  const rows = await fanoutRowsForCapture(args.db, args.capture);
  if (rows === undefined) return {};
  return filterPublishableImages(rows, undefined, args.ctx) === rows
    ? { rows }
    : {};
}

export type PreparedMutationPush = {
  readonly tables: readonly string[];
  readonly pushSeqs: ReadonlyMap<Topic, string>;
  readonly unannounced?: TopicChanges;
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly rowsByTopic?: ReadonlyMap<Topic, Record<string, QueryRow[]>>;
  readonly tablesByTopic?: TopicChanges;
};

export async function prepareMutationPush(args: {
  readonly db: SqlClient;
  readonly auth: TopicMapCtx;
  readonly captures: readonly WriteCaptureSnapshot[];
  readonly topicMap: TopicMap | undefined;
  readonly rowImageFanout: boolean;
  readonly now: () => number;
  readonly onBeforeFinalWrite?: () => void;
  readonly onFinalQuerySent?: () => void;
}): Promise<PreparedMutationPush> {
  const { db, topicMap } = args;
  const capture = mergeCaptures(args.captures);
  const ctx = topicMapCtxFromEnv(args.auth);
  if (topicMap === undefined) {
    const images = await resolveUnmappedFanout({
      db,
      capture,
      ctx,
      rowImageFanout: args.rowImageFanout,
    });
    args.onBeforeFinalWrite?.();
    args.onFinalQuerySent?.();
    return {
      tables: capture.tables,
      pushSeqs: new Map<Topic, string>(),
      ...images,
    };
  }
  const { changes, rowsByTopic } = await resolveTopicsAndFanout({
    db,
    capture,
    topicMap,
    ctx,
    rowImageFanout: args.rowImageFanout,
    nowMs: args.now(),
  });
  const staged = stagedPush(db);
  if (staged === undefined) args.onBeforeFinalWrite?.();
  const pushSeqs = await (staged?.pushSeqs ??
    allocateTopicPushSeqs(db, changes, args.now, args.onFinalQuerySent));
  const unannounced =
    staged === undefined
      ? undefined
      : unannouncedChanges(changes, staged.changes);
  return {
    tables: capture.tables,
    tablesByTopic: changes,
    pushSeqs,
    ...(unannounced === undefined || unannounced.size === 0
      ? {}
      : { unannounced }),
    ...(rowsByTopic === undefined ? {} : { rowsByTopic }),
  };
}

const MOST_NAMES = 8;
const NAMES_A_ROW = /^[\w:.-]{8,160}$/;

function namesIn(args: string): readonly string[] {
  const names: string[] = [];
  JSON.parse(args, (_key, value: unknown) => {
    if (typeof value === 'string' && NAMES_A_ROW.test(value)) names.push(value);
    return value;
  });
  return names;
}

export async function topicsOfRepeatedSaves(args: {
  readonly db: SqlClient;
  readonly auth: TopicMapCtx;
  readonly saves: readonly { readonly args: string }[];
  readonly topicMap: TopicMap;
}): Promise<readonly Topic[]> {
  const { db, auth, saves, topicMap } = args;
  const ctx = topicMapCtxFromEnv(auth);
  const named = new Set(saves.flatMap((save) => namesIn(save.args)));
  const names = [ctx.actorId, ...named].slice(0, MOST_NAMES);
  const ids = [
    ...names,
    ...names.flatMap((one) => names.map((other) => `${one}:${other}`)),
  ];
  const tables = Object.keys(topicMap);
  const images =
    (await fanoutRowsForCapture(db, {
      tables,
      ids: Object.fromEntries(tables.map((table) => [table, ids])),
      images: {},
    })) ?? {};
  const { changes } = await resolveTopicsAndFanout({
    db,
    capture: { tables: Object.keys(images), ids: {}, images },
    topicMap,
    ctx,
    rowImageFanout: false,
  });
  return [...new Set([ownerTopic(ctx.actorId), ...changes.keys()])];
}

export async function settledPushSeqs(
  db: SqlClient,
  { pushSeqs, unannounced }: PreparedMutationPush,
  now: () => number
): Promise<PreparedMutationPush['pushSeqs']> {
  if (unannounced === undefined) return pushSeqs;
  try {
    const late = await allocateTopicPushSeqs(db, unannounced, now);
    return new Map([...pushSeqs, ...late]);
  } catch (error: unknown) {
    warnPush('[pubsub] late allocate failed', error);
    return pushSeqs;
  }
}
