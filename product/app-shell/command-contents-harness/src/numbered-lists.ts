import { assert } from '@platform/assert-shared/singleton';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  deriveScopeRowTopics,
  topicsDeciding,
} from '@platform/sync-engine-client/attach-push-held-rows';
import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import {
  isResultQuery,
  type QueryChannelsCtx,
  type QueryDef,
  type QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import {
  extractResponses,
  validateWireQueryBatch,
} from '@platform/sync-engine-wire-client/query-wire-response';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Database, Row, Trace } from './database';
import { plain, rowsOf } from './database';

type Params = Readonly<Record<string, JsonValue>>;

export type HeardAnotherWay = {
  readonly list: string;
  readonly table: string;
  readonly reason: string;
  readonly isIt: (row: Row) => boolean;
};

export type AnnouncingApp = {
  readonly queries: QueryRegistry;
  readonly topicMap: TopicMap;
  readonly ownChannel: (params: unknown, ctx: QueryChannelsCtx) => Topic[];
  readonly mayHear: (topic: Topic, ctx: QueryChannelsCtx) => boolean;
  readonly alsoAsked: Readonly<Record<string, Params>>;
  readonly heardAnotherWay: readonly HeardAnotherWay[];
};

type AskedList = {
  readonly name: string;
  readonly params: Params;
  readonly changesWith: 'owner' | 'followed';
};

type HeardList = {
  readonly rows: ReadonlyMap<string, string>;
  readonly hash: string;
  readonly stamp: string | undefined;
  readonly numbers: ReadonlyMap<Topic, string>;
};

export type HeardLists = ReadonlyMap<string, HeardList>;

type Answers = ReturnType<typeof validateWireQueryBatch>;

export type Listener = {
  readonly app: AnnouncingApp;
  readonly db: SqlClient;
  readonly actorId: string;
  readonly heard: HeardLists;
  readonly ask: (queries: JsonValue) => Promise<{
    readonly status: number;
    readonly text: string;
  }>;
  readonly numberOf: (topic: Topic) => string;
};

export function numbersIn(database: Database): Listener['numberOf'] {
  const numbers = rowsOf(database, 'sync_engine_topic_seq');
  return (topic) => plain(numbers.get(topic)?.['n'] ?? 0);
}

function paramsOf(
  { alsoAsked }: AnnouncingApp,
  { name, sampleParams }: QueryDef<unknown>
): Params | undefined {
  return sampleParams === undefined ? {} : alsoAsked[name];
}

export function announcedLists(app: AnnouncingApp): readonly AskedList[] {
  const lists = Object.values(app.queries).flatMap((query) => {
    if (isResultQuery(query) || query.changesWith === undefined) return [];
    const params = paramsOf(app, query);
    return params === undefined
      ? []
      : [{ name: query.name, params, changesWith: query.changesWith }];
  });
  assert.nonEmptyArray(lists, 'the app keeps lists that announce a change');
  return lists;
}

async function answersTo(
  { ask }: Listener,
  queries: readonly Params[]
): Promise<Answers> {
  if (queries.length === 0) return [];
  const { status, text } = await ask({ queries: [...queries] });
  assert.equals(status, 200, `the lists are read: ${text}`);
  return validateWireQueryBatch(
    extractResponses(JSON.parse(text)),
    queries.length
  );
}

async function topicsOf(
  { app, db, actorId }: Listener,
  lists: readonly AskedList[]
): Promise<ReadonlyMap<string, readonly Topic[]>> {
  const ctx = { actorId };
  const followed = await deriveScopeRowTopics({
    db,
    topicMap: app.topicMap,
    queryRegistry: app.queries,
    defaultEntryChannel: app.ownChannel,
    channelsCtx: ctx,
    active: lists.map(({ name, params }) => ({ scope: name, name, params })),
  });
  return new Map(
    [...followed].map(([name, topics]) => [
      name,
      [...topicsDeciding(app.queries[name], new Set(topics), actorId)].filter(
        (topic) => app.mayHear(topic, ctx)
      ),
    ])
  );
}

async function unaskedAgain(
  listener: Listener,
  lists: readonly AskedList[]
): Promise<ReadonlySet<string>> {
  const { heard, numberOf } = listener;
  const known = lists.flatMap((list) => {
    const last = heard.get(list.name);
    return last === undefined ? [] : [{ ...list, last }];
  });
  const stamped = known.flatMap(({ name, params, changesWith, last }) =>
    changesWith === 'owner' && last.stamp !== undefined
      ? [{ name, params, lastHash: last.hash, stamp: last.stamp }]
      : []
  );
  const answers = await answersTo(listener, stamped);
  const silent = known.filter(({ last }) =>
    [...last.numbers].every(([topic, number]) => numberOf(topic) === number)
  );
  return new Set([
    ...stamped
      .filter((_, index) => answers[index]?.status === 'not_modified')
      .map(({ name }) => name),
    ...silent.map(({ name }) => name),
  ]);
}

type AnsweredRow = { readonly table: string; readonly row: Row };

const keyOf = ({ table, row }: AnsweredRow): string =>
  `${table} ${String(row['id'])}`;

function withoutItsForm(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

const textOf = ({ row }: AnsweredRow): string =>
  canonicalJson(
    Object.entries(row).map(([column, value]) => [
      column,
      withoutItsForm(value),
    ])
  );

function hiddenIn(
  { app, heard }: Listener,
  list: string,
  rows: readonly AnsweredRow[]
): readonly Trace[] {
  const held = heard.get(list)?.rows;
  const isKnown = ({ table, row }: AnsweredRow): boolean =>
    app.heardAnotherWay.some(
      (way) => way.list === list && way.table === table && way.isIt(row)
    );
  return rows.flatMap((answered) => {
    const [key, text] = [keyOf(answered), textOf(answered)];
    if (held?.get(key) === text || isKnown(answered)) return [];
    return [
      {
        place: `${answered.table} in ${list}`,
        text: `${list} counts as unchanged, but ${key} is ${text} instead of ${String(held?.get(key))}`,
      },
    ];
  });
}

export async function hearLists(listener: Listener): Promise<{
  readonly heard: HeardLists;
  readonly hidden: readonly Trace[];
}> {
  const { app, heard, numberOf } = listener;
  const lists = announcedLists(app);
  const unasked = await unaskedAgain(listener, lists);
  const answers = await answersTo(
    listener,
    lists.map(({ name, params }) => ({ name, params, stamp: '' }))
  );
  const topics = await topicsOf(listener, lists);
  const next = new Map(heard);
  const hidden: Trace[] = [];
  for (const [index, { name }] of lists.entries()) {
    const answer = answers[index];
    assert.defined(answer, 'every list is answered');
    if (answer.status !== 'ok' || !('tables' in answer)) continue;
    const rows = Object.entries(answer.tables).flatMap(([table, found]) =>
      found.map((row) => ({ table, row }))
    );
    if (unasked.has(name)) hidden.push(...hiddenIn(listener, name, rows));
    next.set(name, {
      rows: new Map([
        ...(heard.get(name)?.rows ?? []),
        ...rows.map((answered) => [keyOf(answered), textOf(answered)] as const),
      ]),
      hash: answer.hash,
      stamp: answer.stamp,
      numbers: new Map(
        (topics.get(name) ?? []).map((topic) => [topic, numberOf(topic)])
      ),
    });
  }
  return { heard: next, hidden };
}
