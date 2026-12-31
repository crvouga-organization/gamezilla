import { expect, test } from 'bun:test';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';

const ctx: QueryCtx = {
  db: { query: async () => [] },
  env: {
    actorId: 'alice',
    accountId: null,
    deviceId: 'device-1',
    isAnon: false,
    now: () => new Date(0),
  },
};

test('a query without declared hydrates resolves them from its first run', async () => {
  const query = defineQuery({
    name: 'legacyNotes',
    async run() {
      return { notes: [] };
    },
  });
  expect(query.hydrates).toEqual([]);
  await query.run(ctx, {});
  expect(query.hydrates).toEqual(['notes']);
});

test('a later run returning different keys is rejected once hydrates resolve', async () => {
  let first = true;
  const query = defineQuery({
    name: 'shiftingNotes',
    async run() {
      return first ? { notes: [] } : { profiles: [] };
    },
  });
  await query.run(ctx, {});
  first = false;
  await expect(query.run(ctx, {})).rejects.toThrow('run keys');
});

test('declared hydrates must be distinct and non-empty', () => {
  expect(() =>
    defineQuery({
      name: 'duplicateHydrates',
      hydrates: ['notes', 'notes'],
      async run() {
        return { notes: [] };
      },
    })
  ).toThrow('declare distinct non-empty table names');
});
