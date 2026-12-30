import sql, { join } from '@platform/sql-shared/sql';
import { markBefore } from '@platform/sync-engine-shared/bookmark';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import * as z from 'zod';

const OPEN = 'errand:open';
const DONE = 'errand:done';
const AMENDED = 'errand:amended';
const UNCHANGED = 'errand:none';

const ERRANDS_KEPT_IN_VIEW = 2;

export const startErrand = defineMutation({
  name: 'startErrand',
  args: z.object({ id: z.string(), body: z.string() }),
  async run({ tx, env }, { id, body }) {
    const now = (env.serverNow ?? env.now)().toISOString();
    await tx.run(sql`
      INSERT INTO notes (id, title, body, owner_id, created_at, updated_at)
      VALUES (${id}, ${OPEN}, ${body}, ${env.actorId}, ${now}, ${now})
      ON CONFLICT (id) DO NOTHING
    `);
  },
});

export const finishErrand = defineMutation({
  name: 'finishErrand',
  args: z.object({ id: z.string() }),
  async run({ tx, env }, { id }) {
    await tx.run(sql`
      UPDATE notes SET title = ${DONE}
      WHERE id = ${id} AND owner_id = ${env.actorId} AND title = ${OPEN}
    `);
  },
});

export const amendErrand = defineMutation({
  name: 'amendErrand',
  args: z.object({ id: z.string(), body: z.string() }),
  async run({ tx, env }, { id, body }) {
    await tx.run(sql`
      UPDATE notes SET title = ${AMENDED}, body = ${body}
      WHERE id = ${id} AND owner_id = ${env.actorId}
        AND title IN (${DONE}, ${AMENDED})
    `);
  },
});

export function isAmendedErrand(row: QueryRow): boolean {
  return row['title'] === AMENDED;
}

export const errandsQuery = defineQuery({
  hydrates: ['notes'],
  name: 'errands',
  limit: 500,
  bookmark: {
    next: ({ notes = [] }, isWhole) =>
      isWhole
        ? markBefore({
            settled: notes.filter((row) => row['title'] !== OPEN),
            keep: ERRANDS_KEPT_IN_VIEW,
          })
        : null,
    async open({ db, env }) {
      const notes = await db.query(sql`
        SELECT id FROM notes
        WHERE owner_id = ${env.actorId} AND title = ${OPEN}
        ORDER BY id ASC
      `);
      return notes.map((note) => String(note['id']));
    },
  },
  async run({ db, env, bookmark }) {
    if (bookmark === undefined) {
      const notes = await db.query(sql`
        SELECT id, folder_id, title, body, owner_id, created_at, deleted_at
        FROM notes
        WHERE owner_id = ${env.actorId}
        ORDER BY id ASC
      `);
      return { notes };
    }
    const { changedBehind, mark, open } = bookmark;
    const behind = changedBehind ? AMENDED : UNCHANGED;
    const named: readonly string[] = open.length === 0 ? [''] : open;
    const notes = await db.query(sql`
      SELECT id, folder_id, title, body, owner_id, created_at, deleted_at
      FROM notes
      WHERE owner_id = ${env.actorId}
        AND (
          created_at >= ${mark} OR title = ${OPEN} OR title = ${behind}
          OR id IN (${join(named)})
        )
      ORDER BY id ASC
    `);
    return { notes };
  },
});

export const ERRANDS_SESSION = { name: 'errands', params: {} } as const;
