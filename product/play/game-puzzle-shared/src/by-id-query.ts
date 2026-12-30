import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryHeldCtx } from '@platform/sync-engine-shared/queries-types';
import { puzzleCatalogueChannels } from '@product/game-puzzle-shared/puzzle-catalogue';
import * as z from 'zod';

async function isPuzzleHere(
  { db }: QueryHeldCtx,
  { id }: { readonly id: string }
): Promise<boolean> {
  const rows = await db.query(
    sql`SELECT id FROM chess_puzzles WHERE id = ${id} LIMIT 1`
  );
  return rows.length > 0;
}

export const puzzleFeedByIdQuery = defineQuery({
  hydrates: ['chess_puzzles'],
  name: 'chessPuzzleById',
  changesWith: 'followed',
  heldByNewOwner: isPuzzleHere,
  params: z.object({ id: z.string().min(1) }),
  sampleParams: { id: 'id_x' },
  limit: 1,
  entryChannel: () => puzzleCatalogueChannels(),
  async run(ctx, { id }) {
    const rows = await ctx.db.query(sql`
      SELECT id, fen, moves, rating, rating_deviation, popularity, nb_plays,
             themes, game_url, opening_tags, deleted_at
      FROM chess_puzzles
      WHERE id = ${id}
      ORDER BY id
`);
    return { chess_puzzles: rows };
  },
});
