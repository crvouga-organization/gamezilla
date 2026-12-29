import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import * as z from 'zod';

export const appendNoteToken = defineMutation({
  name: 'appendNoteToken',
  args: z.object({
    id: z.string(),
    token: z.string(),
  }),
  async run({ tx }, { id, token }) {
    await tx.run(sql`
      UPDATE notes
      SET body = body || ${`|${token}`}
      WHERE id = ${id} AND deleted_at IS NULL
    `);
  },
});

const JOT_WAITS_MS = 20_000;

export const jotNote = defineMutation({
  name: 'jotNote',
  concerns: 'owner',
  args: z.object({ id: z.string(), pieces: z.array(z.string()).min(1) }),
  sharedLater: {
    waitsMs: () => JOT_WAITS_MS,
    takesIn: {
      join: (waiting, next) =>
        next.id === waiting.id
          ? { id: next.id, pieces: [...waiting.pieces, ...next.pieces] }
          : null,
      forget: async () => ({}),
    },
  },
  async run({ tx, env }, { id, pieces }) {
    await tx.run(sql`
      INSERT INTO notes (id, folder_id, title, body, owner_id)
      VALUES (${id}, ${null}, ${''}, ${pieces.join('')}, ${env.actorId})
      ON CONFLICT (id) DO UPDATE SET
        body = notes.body || excluded.body,
        deleted_at = NULL
    `);
  },
});

export function appendedTokens(body: string): string[] {
  return body.split('|').slice(1);
}
