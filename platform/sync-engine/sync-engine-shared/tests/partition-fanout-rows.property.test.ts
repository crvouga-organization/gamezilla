import { expect, test } from 'bun:test';
import { createRecordingSqlClient } from '@platform/db-schema-shared/fake-sql-client';
import { assertProperty } from '@platform/property-shared/assert-property';
import { partitionFanoutRowsByTopic } from '@platform/sync-engine-shared/partition-fanout-rows';
import { filterPublishableImages } from '@platform/sync-engine-shared/row-image-guard';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import {
  topicsFromHeldRows,
  topicsFromWriteCapture,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import fc from 'fast-check';

const CTX: TopicMapCtx = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'device',
  isAnon: false,
};
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

test('companion restrictions never introduce an audience or query when none is eligible', async () => {
  let calls = 0;
  const extra = { folders: [{ id: 'shared' }] };
  const args = {
    db: createRecordingSqlClient(),
    ctx: CTX,
    restrictCompanionsToPrimaryTopics: true,
    topicMap: {
      notes: {
        topics: destinations,
        rowImage: {
          companionRows: () => {
            calls++;
            return new Map([
              ['user:alice', extra],
              ['user:bob', extra],
            ]);
          },
        },
      },
    },
  };
  const hidden = await partitionFanoutRowsByTopic({
    ...args,
    rows: { notes: [{ id: 'hidden', topics: [] }] },
  });
  expect(hidden.size).toBe(0);
  expect(calls).toBe(0);
  const notes = [{ id: 'visible', topics: ['user:alice'] }];
  const visible = await partitionFanoutRowsByTopic({
    ...args,
    rows: { notes },
  });
  expect(calls).toBe(1);
  expect([...visible]).toEqual([['user:alice', { notes, ...extra }]]);
});

test('batch subscriptions use all live rows once and retain the held view', () => {
  const notes = [{ id: 'n1' }, { id: 'n2' }];
  const held = { folders: [{ id: 'f' }] };
  let calls = 0;
  const topics = topicsFromHeldRows({
    topicMap: {
      notes: {
        topics: () => [],
        subscribeTopics: () => {
          throw new Error('Unexpected per-row lookup');
        },
        subscribeTopicsForRows(rows, ctx, snapshot) {
          calls++;
          expect(rows).toBe(notes);
          expect(ctx).toBe(CTX);
          expect(snapshot).toBe(held);
          return ['room:second', 'room:first', 'room:second'];
        },
      },
    },
    liveRowsByTable: { notes },
    held,
    ctx: CTX,
    entryTopics: ['room:first'],
  });
  expect(calls).toBe(1);
  expect(topics).toEqual(['room:first', 'room:second']);
});

function destinations(row: QueryRow): readonly string[] {
  const topics = row['topics'];
  if (!isStringArray(topics))
    throw new Error('row.topics must be an array of topic strings');
  return topics;
}
const arbRow = fc.record({
  id: fc.constantFrom('same', 'other'),
  topics: fc.array(fc.constantFrom('user:alice', 'user:bob', 'room:shared'), {
    maxLength: 4,
  }),
  publish: fc.boolean(),
  deleted_at: fc.option(fc.constant('2026-10-24'), { nil: null }),
});
const arbRows = fc.dictionary(
  fc.constantFrom('notes', 'folders', 'ignored'),
  fc.array(arbRow, { maxLength: 8 })
);

function topicMap(batch: boolean): TopicMap {
  const entry = {
    topics: destinations,
    ...(batch
      ? { topicsByRow: (rows: readonly QueryRow[]) => rows.map(destinations) }
      : {}),
    rowImage: { publish: (row: QueryRow) => row['publish'] === true },
  };
  return { notes: entry, folders: entry };
}

function oracle(rows: Readonly<Record<string, readonly QueryRow[]>>) {
  const known = Object.entries(rows).filter(([table]) => table !== 'ignored');
  const topics = [
    ...new Set(known.flatMap(([, values]) => values.flatMap(destinations))),
  ].sort();
  return topics.map((topic): [string, Record<string, QueryRow[]>] => [
    topic,
    Object.fromEntries(
      known.flatMap(([table, values]) => {
        const matching = values.filter((row) =>
          destinations(row).includes(topic)
        );
        return matching.length === 0 ? [] : [[table, matching]];
      })
    ),
  ]);
}

test('batch row routing equals individual destinations through vetoes and repeated ids', async () => {
  await assertProperty(
    'batch row images preserve their exact privacy partition',
    fc.asyncProperty(arbRows, fc.boolean(), async (rows, batch) => {
      const map = topicMap(batch);
      const publishable = filterPublishableImages(rows, map, CTX);
      const actual = await partitionFanoutRowsByTopic({
        topicMap: map,
        rows: publishable,
        ctx: CTX,
      });
      expect(
        [...actual].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      ).toEqual(oracle(publishable));
    })
  );
});

test('a batch keeps earlier and later owners of one id on their own channels', async () => {
  const previous = {
    id: 'same',
    topics: ['user:alice', 'user:alice'],
    publish: true,
    deleted_at: '2026-10-24',
  };
  const next = {
    id: 'same',
    topics: ['user:bob'],
    publish: true,
    deleted_at: null,
  };
  const secret = { id: 'hidden', topics: ['user:carol'], publish: false };
  let batches = 0;
  const map: TopicMap = {
    notes: {
      topics: () => {
        throw new Error('Batch must replace individual database lookups');
      },
      topicsByRow: (rows) => {
        batches++;
        return rows.map(destinations);
      },
      rowImage: { publish: (row) => row['publish'] === true },
    },
  };
  const rows = filterPublishableImages(
    { notes: [previous, next, secret] },
    map,
    CTX
  );
  const actual = await partitionFanoutRowsByTopic({
    topicMap: map,
    rows,
    ctx: CTX,
  });
  expect(actual.get('user:alice')).toEqual({ notes: [previous] });
  expect(actual.get('user:bob')).toEqual({ notes: [next] });
  expect(actual.has('user:carol')).toBe(false);
  expect(batches).toBe(1);
});

test.each([0, 3])(
  'a batch returning %s results for two rows fails closed',
  async (count) => {
    const rows = [{ id: 'same' }, { id: 'same' }];
    const map: TopicMap = {
      notes: {
        topics: () => ['user:alice'],
        topicsByRow: () => Array.from({ length: count }, () => ['user:alice']),
      },
    };
    await expect(
      partitionFanoutRowsByTopic({
        topicMap: map,
        rows: { notes: rows },
        ctx: CTX,
      })
    ).rejects.toThrow('batch destinations must match the row count');
    await expect(
      topicsFromWriteCapture({
        topicMap: map,
        capture: { tables: ['notes'], ids: {}, images: { notes: rows } },
        ctx: CTX,
      })
    ).rejects.toThrow('batch destinations must match the row count');
  }
);
