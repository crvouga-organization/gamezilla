import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { createTableVersions } from '@platform/sync-engine-client/table-versions';
import {
  defineQuery,
  resolveQueryHydrates,
} from '@platform/sync-engine-shared/define-query';
import { queryRegistry } from '@platform/sync-engine-shared/queries-registry';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { openPhone } from './errand-list';

const QUERIES = [
  defineQuery({
    name: 'errands-list',
    run: () => Promise.resolve({ errands: [] }),
  }),
  defineQuery({
    name: 'letters-list',
    run: () => Promise.resolve({ letters: [] }),
  }),
];

const LISTS = QUERIES.map(({ name }) => name);

async function openDevice() {
  const phone = await openPhone();
  await Promise.all(QUERIES.map(resolveQueryHydrates));
  const registry = queryRegistry(QUERIES);
  const tables = createTableVersions({
    db: phone.db,
    bus: createTableChangeBus,
    queryOf: (scope) => registry[scope],
    onError: (error) => {
      throw error;
    },
  });
  return {
    phone,
    writes: (change: 'waiting' | 'settled') =>
      phone.wrote(
        { id: 'milk', state: 'open', created_at: '2026-10-01T00:00:00.000Z' },
        change
      ),
    versionOf: tables.scopeVersion,
    looks: () => tables.listsWithLeftovers(LISTS),
    [Symbol.asyncDispose]: () => phone[Symbol.asyncDispose](),
  };
}

test('a change nobody vouches for any more sends its lists to the server once', async () => {
  await using device = await openDevice();
  await device.writes('settled');
  const before = LISTS.map(device.versionOf);

  expect(await device.looks()).toEqual([]);
  expect(await device.looks()).toEqual(['errands-list']);
  expect(LISTS.map(device.versionOf)).toEqual([
    (before[0] ?? 0) + 1,
    before[1] ?? 0,
  ]);
  expect(await device.looks()).toEqual([]);
  expect(await device.looks()).toEqual([]);
});

test('a change that is confirmed between two looks asks for nothing', async () => {
  await using device = await openDevice();
  await device.writes('settled');
  expect(await device.looks()).toEqual([]);
  await device.phone.db.run(sql`
    UPDATE sync_engine_optimistic_peer_rows
    SET deleted_at = ${'2026-10-02T00:00:00.000Z'} WHERE deleted_at IS NULL
  `);
  expect(await device.looks()).toEqual([]);
});

test('a change that still waits to be sent asks for nothing', async () => {
  await using device = await openDevice();
  await device.writes('waiting');
  expect(await device.looks()).toEqual([]);
  expect(await device.looks()).toEqual([]);
  expect(await device.looks()).toEqual([]);
});
