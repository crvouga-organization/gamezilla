import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  extractQueryTables,
  extractWorkload,
} from '@platform/sync-engine-shared/extract-workload';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';

function notesQuery(
  run: (ctx: QueryCtx) => Promise<unknown>,
  traits: Pick<Parameters<typeof defineQuery>[0], 'bookmark'> = {}
) {
  return defineQuery({
    hydrates: ['notes'],
    name: 'notes',
    limit: 1,
    ...traits,
    run: async (ctx) => {
      await run(ctx);
      return { notes: [] };
    },
  });
}

const mine = (ctx: QueryCtx) =>
  ctx.db.query(sql`SELECT id FROM notes WHERE owner_id = ${ctx.env.actorId}`);

test('every statement of a list is known with the tables it reads', async () => {
  const notes = notesQuery(async (ctx) => {
    await mine(ctx);
    await ctx.db.query(sql`SELECT id FROM tags WHERE id = ${'one'}`);
  });
  const { queries } = await extractWorkload({ notes });
  expect(
    queries.map(({ name, hydrates, statements }) => ({
      name,
      hydrates,
      indexes: statements.map(({ index }) => index),
    }))
  ).toEqual([{ name: 'notes', hydrates: ['notes'], indexes: [0, 1] }]);
  expect(await extractQueryTables({ notes })).toEqual(
    new Map([['notes', ['notes', 'tags']]])
  );
});

test('a list with a bookmark is measured with and without one', async () => {
  const seen: (boolean | null)[] = [];
  const notes = notesQuery(
    async (ctx) => {
      seen.push(ctx.bookmark?.changedBehind ?? null);
      await mine(ctx);
    },
    { bookmark: { next: () => null, open: async () => [] } }
  );
  const { queries } = await extractWorkload({ notes });
  expect(seen).toEqual([null, false, true]);
  expect(queries[0]?.statements.map(({ index }) => index)).toEqual([0, 1, 2]);
});

test('a list that asks nothing, or asks differently for each person, is refused', async () => {
  const silent = notesQuery(async () => undefined);
  await expect(extractWorkload({ silent })).rejects.toThrow(
    'captured zero statements'
  );
  const fickle = notesQuery((ctx) =>
    ctx.env.isAnon ? ctx.db.query(sql`SELECT id FROM tags`) : mine(ctx)
  );
  const person = { actorId: 'a', deviceId: 'd', accountId: null };
  await expect(
    extractWorkload({ fickle }, [
      { ...person, isAnon: true },
      { ...person, isAnon: false },
    ])
  ).rejects.toThrow('fingerprint divergence');
});
