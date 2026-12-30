import { expect, test } from 'bun:test';
import { assertChannelExhaustiveness } from '@platform/sync-engine-shared/channel-exhaustiveness';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type {
  QueryCtx,
  QueryTables,
} from '@platform/sync-engine-shared/queries-types';

const ctx: QueryCtx = {
  db: { query: async () => [] },
  env: {
    actorId: 'person',
    deviceId: 'device',
    accountId: 'account',
    isAnon: false,
    now: () => new Date(42),
  },
};

test('table dependencies are available before loading and checked on the first and later reads', async () => {
  let reads = 0;
  const tables = ['notes'];
  const q = defineQuery({
    name: 'notesForAccount',
    hydrates: tables,
    entryChannel: false,
    async run(c): Promise<QueryTables> {
      reads++;
      if (reads === 1) return { unexpected: [] };
      return { notes: reads === 2 ? [] : [{ id: c.env.actorId }] };
    },
  });
  tables.push('extra');
  await assertChannelExhaustiveness({}, [q]);
  expect(reads).toBe(0);
  expect(q.hydrates).toEqual(['notes']);
  await expect(q.run(ctx, {})).rejects.toThrow('run keys');
  expect(await q.run(ctx, {})).toEqual({ notes: [] });
  expect(await q.run(ctx, {})).toEqual({ notes: [{ id: 'person' }] });
});

test('table dependencies cannot be empty, repeated or unnamed', () => {
  for (const hydrates of [[], ['a', 'a'], ['']]) {
    expect(() =>
      defineQuery({ name: 'badTables', hydrates, run: async () => ({ a: [] }) })
    ).toThrow('distinct non-empty');
  }
});

test('only authorization receives caller identity for a shared single or grouped read', async () => {
  const seen: string[][] = [];
  const q = defineQuery({
    name: 'publicNotes',
    hydrates: ['notes'],
    sharedCacheTopic: 'public:notes',
    authorize: async (c) => c.env.accountId === 'account',
    async run(c) {
      seen.push(Object.keys(c));
      return { notes: [] };
    },
    async runMany(c, list) {
      seen.push(Object.keys(c));
      return list.map(() => ({ unexpected: [] }));
    },
  });
  expect(await q.authorize?.(ctx, {})).toBe(true);
  await q.run(ctx, {});
  await expect(q.runMany?.(ctx, [{}])).rejects.toThrow('run keys');
  expect(seen).toEqual([['db'], ['db']]);
});
