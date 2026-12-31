import sql from '@platform/sql-shared/sql';
import { markBefore } from '@platform/sync-engine-shared/bookmark';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import * as z from 'zod';

export const myNotes = defineQuery({
  hydrates: ['notes'],
  name: 'myNotes',
  changesWith: 'owner',
  params: z.object({ folder: z.string().optional() }),
  run: async ({ db, env }) => ({
    notes: await db.query(
      sql`SELECT * FROM notes WHERE owner_id = ${env.actorId} ORDER BY id`
    ),
  }),
});

export const myFolders = defineQuery({
  hydrates: ['folders'],
  name: 'myFolders',
  changesWith: 'owner',
  run: async ({ db, env }) => ({
    folders: await db.query(
      sql`SELECT * FROM folders WHERE owner_id = ${env.actorId} ORDER BY id`
    ),
  }),
});

export const recentNotes = defineQuery({
  hydrates: ['notes'],
  name: 'recentNotes',
  changesWith: 'owner',
  bookmark: {
    next: ({ notes = [] }, isWhole) =>
      isWhole ? markBefore({ settled: notes, keep: 1 }) : null,
    open: async () => [],
  },
  run: async ({ db, env, bookmark }) => ({
    notes: await db.query(
      sql`SELECT * FROM notes
        WHERE owner_id = ${env.actorId} AND created_at >= ${bookmark?.mark ?? ''}
        ORDER BY id`
    ),
  }),
});

export const everyNote = defineQuery({
  hydrates: ['notes'],
  name: 'everyNote',
  run: async ({ db }) => ({
    notes: await db.query(sql`SELECT * FROM notes ORDER BY id`),
  }),
});
