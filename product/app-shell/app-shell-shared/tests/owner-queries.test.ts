import { expect, test } from 'bun:test';
import type { Topic } from '@platform/pubsub-shared/topic';
import { selectSourceTables } from '@platform/sync-engine-shared/classify';
import { resolveQueryStubParams } from '@platform/sync-engine-shared/define-query';
import { extractWorkload } from '@platform/sync-engine-shared/extract-workload';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import {
  isResultQuery,
  type QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import {
  canSubscribeToTopic,
  defaultEntryChannel,
} from '@product/app-module-shared/sync';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { APP } from '@product/app-shell-shared/app-subs';

const TOPIC_MAP: TopicMap = APP.topicMap;
const PERSON = {
  actorId: 'person',
  deviceId: 'device',
  accountId: 'person',
  isAnon: false,
};

const ANNOUNCED_ANOTHER_WAY: Readonly<Record<string, readonly string[]>> = {
  puzzleContentPlatformPacks: [
    'puzzle_content_publications',
    'puzzle_content_revisions',
  ],
};

function rowNaming(id: string): Record<string, unknown> {
  return new Proxy(
    {},
    {
      get: (_row, column) =>
        column === 'device_id' && id === PERSON.actorId ? PERSON.deviceId : id,
    }
  );
}

function queriesThatChangeWith(whom: 'owner' | 'followed') {
  return Object.values(APP_QUERIES).filter(
    (query): query is QueryDef<unknown> =>
      !isResultQuery(query) && query.changesWith === whom
  );
}

async function tablesReadBy(queries: readonly QueryDef<unknown>[]) {
  const names = new Set(queries.map(({ name }) => name));
  const workload = await extractWorkload(APP_QUERIES);
  const read = new Map(
    queries.map(({ name, hydrates }) => [name, new Set(hydrates)])
  );
  for (const { name, statements } of workload.queries) {
    if (!names.has(name)) continue;
    for (const { text, sql: source } of statements)
      for (const table of selectSourceTables({ text: text ?? source }) ?? [])
        read.get(name)?.add(table);
  }
  return read;
}

async function announcedOn(
  table: string,
  naming: string
): Promise<readonly Topic[]> {
  const entry = TOPIC_MAP[table];
  if (entry === undefined) return [];
  const db: MutationDb = Object.assign(Object.create(null), {
    query: async () => [rowNaming(naming)],
    run: async () => {
      throw new Error('finding out whom to tell writes nothing');
    },
  });
  return entry.topics(rowNaming(naming), PERSON, db);
}

async function followedBy(query: QueryDef<unknown>) {
  const params = await resolveQueryStubParams(query);
  const entry =
    query.entryChannel === false
      ? []
      : (query.entryChannel?.(params, PERSON) ??
        defaultEntryChannel(params, PERSON));
  const isPersonal = entry.some(
    (topic) => topic.startsWith('room:') || topic === ownerTopic(PERSON.actorId)
  );
  return { entry, isPersonal };
}

test('a query that changes with its owner reads only tables whose changes reach that person', async () => {
  const queries = queriesThatChangeWith('owner');
  expect(queries.length).toBeGreaterThan(20);
  const unheard: string[] = [];
  for (const [name, tables] of await tablesReadBy(queries)) {
    expect(tables.size).toBeGreaterThan(0);
    for (const table of tables) {
      const topics = await announcedOn(table, PERSON.actorId);
      if (!topics.includes(ownerTopic(PERSON.actorId)))
        unheard.push(`${name} reads ${table}`);
    }
  }
  expect(unheard).toEqual([]);
});

test('a query that changes with what it follows reads only tables announced there', async () => {
  const queries = queriesThatChangeWith('followed');
  expect(queries.length).toBeGreaterThan(10);
  const reads = await tablesReadBy(queries);
  const unheard: Record<string, readonly string[]> = {};
  for (const query of queries) {
    const { entry, isPersonal } = await followedBy(query);
    expect(entry).not.toEqual([]);
    expect(
      entry.filter((topic) => !canSubscribeToTopic(topic, PERSON))
    ).toEqual([]);
    for (const table of reads.get(query.name) ?? []) {
      const topics = await announcedOn(
        table,
        isPersonal ? PERSON.actorId : 'somebody'
      );
      const isHeard = topics.some(
        (topic) =>
          entry.includes(topic) || (isPersonal && topic.startsWith('room:'))
      );
      if (!isHeard)
        unheard[query.name] = [...(unheard[query.name] ?? []), table];
    }
  }
  expect(unheard).toEqual(ANNOUNCED_ANOTHER_WAY);
});
