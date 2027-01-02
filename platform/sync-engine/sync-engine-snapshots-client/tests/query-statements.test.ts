import { describe, expect, test } from 'bun:test';
import sql, { empty } from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import {
  describeQueryStatements,
  standsAlone,
} from '@platform/sync-engine-snapshots-client/query-statements';

describe('standsAlone', () => {
  test('treats a single-table, single-statement bookmarked query without LIMIT as standing alone', async () => {
    const query = defineQuery({
      name: 'bookmarkedSingleTable',
      hydrates: ['notes'],
      changesWith: 'owner',
      bookmark: {
        next: () => '1',
        open: async () => [],
      },
      async run({ db, env, bookmark }) {
        const rows = await db.query(sql`
          SELECT id, body FROM notes
          WHERE owner_id = ${env.actorId}
            ${bookmark === undefined ? empty : sql`AND seq >= ${bookmark.mark}`}
        `);
        return { notes: rows };
      },
    });
    await describeQueryStatements(query);
    expect(standsAlone(query)).toBe(true);
  });

  test('keeps a non-bookmarked single-table query standing alone', async () => {
    const query = defineQuery({
      name: 'plainSingleTable',
      hydrates: ['notes'],
      changesWith: 'owner',
      async run({ db, env }) {
        return {
          notes: await db.query(sql`
            SELECT id FROM notes WHERE owner_id = ${env.actorId}
          `),
        };
      },
    });
    await describeQueryStatements(query);
    expect(standsAlone(query)).toBe(true);
  });

  test('rejects bookmarked queries with a JOIN, another table across samples, multiple statements, or LIMIT', async () => {
    const joined = defineQuery({
      name: 'bookmarkedJoin',
      hydrates: ['notes'],
      bookmark: { next: () => '1', open: async () => [] },
      async run({ db, env }) {
        return {
          notes: await db.query(sql`
            SELECT n.id FROM notes n JOIN tags t ON t.note_id = n.id
            WHERE n.owner_id = ${env.actorId}
          `),
        };
      },
    });
    const otherTable = defineQuery({
      name: 'bookmarkedOtherTable',
      hydrates: ['notes'],
      bookmark: { next: () => '1', open: async () => [] },
      async run({ db, env, bookmark }) {
        return {
          notes: await db.query(
            bookmark?.changedBehind === true
              ? sql`SELECT id FROM archive WHERE owner_id = ${env.actorId}`
              : sql`SELECT id FROM notes WHERE owner_id = ${env.actorId}`
          ),
        };
      },
    });
    const multiStatement = defineQuery({
      name: 'bookmarkedMultiStmt',
      hydrates: ['notes'],
      bookmark: { next: () => '1', open: async () => [] },
      async run({ db, env, bookmark }) {
        const rows = await db.query(sql`
          SELECT id FROM notes WHERE owner_id = ${env.actorId}
        `);
        if (bookmark !== undefined) {
          await db.query(sql`
            SELECT id FROM notes WHERE owner_id = ${env.actorId}
          `);
        }
        return { notes: rows };
      },
    });
    const limited = defineQuery({
      name: 'bookmarkedLimit',
      hydrates: ['notes'],
      bookmark: { next: () => '1', open: async () => [] },
      async run({ db, env }) {
        return {
          notes: await db.query(sql`
            SELECT id FROM notes WHERE owner_id = ${env.actorId} LIMIT 10
          `),
        };
      },
    });
    for (const q of [joined, otherTable, multiStatement, limited]) {
      await describeQueryStatements(q);
      expect(standsAlone(q)).toBe(false);
    }
  });
});
