import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Announcement } from '@platform/device-model-harness/live-hub';
import sql from '@platform/sql-shared/sql';
import { reachOf } from '@platform/sync-engine-client/push-lists';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { parseQueryParams } from '@platform/sync-engine-shared/standard-schema';
import { topicsFromHeldRows } from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import {
  describeQueries,
  describeQueryStatements,
  mayRead,
} from '@platform/sync-engine-snapshots-client/query-statements';
import {
  canSubscribeToTopic,
  defaultEntryChannel,
} from '@product/app-module-shared/sync';
import { APP } from '@product/app-shell-shared/app-subs';
import { localSyncActor } from '@product/auth-shared/auth-context';
import { connectionTo } from '@product/command-contents-harness/connection';
import type { Row } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import type { World } from '@product/command-scenarios-harness/world';
import { nowOn } from '@product/product-server-harness/stage';
import type { Asked } from './questions';
import { QUESTIONS } from './questions';
import { tablesNoted } from './reads';

export type Rows = Readonly<Record<string, readonly Row[]>>;

type Topic = Parameters<typeof canSubscribeToTopic>[0];

const queryOf = ({ question }: Asked): QueryContract =>
  present(APP.queries[question], `a question named ${question}`);

await describeQueries(APP.queries);

export const DECIDED_BY_THE_DEVICE: ReadonlySet<string> = new Set([
  'spaces_open_sessions',
]);

function namedTopics(asked: Asked, { member }: Device): readonly Topic[] {
  const { entryChannel = defaultEntryChannel } = queryOf(asked);
  return entryChannel === false
    ? []
    : entryChannel(asked.params, { actorId: member });
}

const mayHear = (topic: Topic, { member }: Device): boolean =>
  canSubscribeToTopic(topic, { actorId: member });

const rowsShown = (asked: Asked): readonly string[] => {
  const query = queryOf(asked);
  return isResultQuery(query) ? [] : query.hydrates;
};

const isDecidedByTheDevice = (asked: Asked): boolean => {
  const tables = rowsShown(asked);
  return (
    tables.length > 0 &&
    tables.every((table) => DECIDED_BY_THE_DEVICE.has(table))
  );
};

export const hearsOfEveryChange = (asked: Asked, device: Device): boolean =>
  queryOf(asked).entryChannel !== false &&
  !isDecidedByTheDevice(asked) &&
  namedTopics(asked, device).every((topic) => mayHear(topic, device));

const isKept = (row: Row): boolean => row['deleted_at'] === null;

export function rowsHeld(answers: Iterable<Rows>): Rows {
  const held = new Map<string, Row[]>();
  for (const answer of answers)
    for (const [table, rows] of Object.entries(answer))
      held.set(table, [...(held.get(table) ?? []), ...rows.filter(isKept)]);
  return Object.fromEntries(held);
}

const asTheAppAsks = (userId: string) =>
  localSyncActor({ accountId: null, deviceId: '', userId, sessionToken: '' });

const SHOWN_SOMEWHERE: ReadonlySet<string> = new Set(
  [...QUESTIONS.keys()].flatMap((question) =>
    rowsShown({ question, params: {} })
  )
);

export const isToldToNobody = (
  table: string,
  row: Row,
  userId: string
): boolean =>
  !SHOWN_SOMEWHERE.has(table) &&
  APP.topicMap[table]?.rowImage?.publish?.(row, asTheAppAsks(userId)) === false;

export function topicsOf(
  asked: Asked,
  device: Device,
  held: Rows
): ReadonlySet<string> {
  const topics = topicsFromHeldRows({
    topicMap: APP.topicMap,
    ctx: asTheAppAsks(device.member),
    held,
    liveRowsByTable: Object.fromEntries(
      rowsShown(asked).map((table) => [table, held[table] ?? []])
    ),
    entryTopics: namedTopics(asked, device),
  });
  return new Set(topics.filter((topic) => mayHear(topic, device)));
}

export function makesAskAgain(
  query: QueryContract,
  { member }: Device,
  message: Announcement
): boolean {
  if (isResultQuery(query)) return true;
  const reach = reachOf(query, message, { actorId: member });
  return reach === 'lacking' || reach === 'later';
}

export function concerns(
  asked: Asked,
  topics: ReadonlySet<string>,
  sources: readonly string[] | null
): (announcement: Announcement) => boolean {
  const query = queryOf(asked);
  return ({ topic, tables }) =>
    topics.has(topic) &&
    (tables.length === 0 || mayRead(query, new Set(tables), sources));
}

const actorOn = ({ id, member, hasAccount }: Device) =>
  localSyncActor({
    accountId: hasAccount ? member : null,
    deviceId: id,
    userId: member,
    sessionToken: hasAccount ? 'signed in' : null,
  });

export async function tablesNobodyNamed(
  { stage, parts }: Pick<World, 'stage' | 'parts'>,
  asked: Asked,
  device: Device
): Promise<readonly string[]> {
  const query = present(parts.app.queries[asked.question], 'a question');
  if (isResultQuery(query)) return [];
  const { params: schema } = query;
  assert.defined(schema, `${asked.question} checks its arguments`);
  const params = await parseQueryParams(schema, asked.params);
  if (!params.ok) return [];
  await describeQueryStatements(query);
  const client = connectionTo(stage.place.database);
  const tables = new Set<string>();
  await query.run(
    {
      db: tablesNoted(tables, {
        query: (statement) => client.query(sql<QueryRow>`${statement}`),
      }),
      env: { ...actorOn(device), now: () => new Date(nowOn(stage)) },
    },
    params.value
  );
  return [...tables].filter((table) => !mayRead(query, new Set([table]), null));
}
