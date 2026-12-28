import { expect, test } from 'bun:test';
import { selectSourceTables } from '@platform/sync-engine-shared/classify';
import { extractWorkload } from '@platform/sync-engine-shared/extract-workload';
import { ownerTopic } from '@platform/sync-engine-shared/owner-changes';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { APP } from '@product/app-shell-shared/app-subs';

const TOPIC_MAP: TopicMap = APP.topicMap;
const PERSON = {
  actorId: 'person',
  deviceId: 'device',
  accountId: 'person',
  isAnon: false,
};
const EVERY_COLUMN_NAMES_THE_PERSON = new Proxy(
  {},
  { get: () => PERSON.actorId }
);

async function tablesReadBy(names: ReadonlySet<string>) {
  const { queries } = await extractWorkload(APP_QUERIES);
  return queries
    .filter(({ name }) => names.has(name))
    .flatMap(({ name, statements }) =>
      statements.flatMap(({ text, sql: source }) =>
        (selectSourceTables({ text: text ?? source }) ?? []).map((table) => ({
          name,
          table,
        }))
      )
    );
}

function tellsThePerson(table: string): boolean {
  const entry = TOPIC_MAP[table];
  if (entry === undefined) return false;
  if (entry.topicsByRow !== undefined) return true;
  const topics = entry.topics(EVERY_COLUMN_NAMES_THE_PERSON, PERSON);
  return Array.isArray(topics) && topics.includes(ownerTopic(PERSON.actorId));
}

test('a query that changes with its owner reads only tables whose changes reach that person', async () => {
  const names = new Set(
    Object.values(APP_QUERIES)
      .filter(
        (query) => 'changesWith' in query && query.changesWith === 'owner'
      )
      .map(({ name }) => name)
  );
  expect(names.size).toBeGreaterThan(0);
  const read = await tablesReadBy(names);
  expect(new Set(read.map(({ name }) => name))).toEqual(names);
  expect(read.filter(({ table }) => !tellsThePerson(table))).toEqual([]);
});
