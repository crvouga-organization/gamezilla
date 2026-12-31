import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { puzzleDailyResultsOwned } from '@product/game-puzzle-daily-shared/daily-results-query';
import {
  puzzleContentAttemptsOwned,
  puzzleContentPositionsOwned,
} from '@product/game-puzzle-shared/attempt-query';
import { puzzleContentDraftCopies } from '@product/game-puzzle-shared/content-detail-queries';
import {
  puzzleContentBuiltInPacks,
  puzzleContentOwned,
  puzzleContentPublished,
} from '@product/game-puzzle-shared/content-queries';
import { PUBLISHED_PAGE_START } from '@product/game-puzzle-shared/content-query-scope';
import { CONTENT_TABLES } from '@product/game-puzzle-shared/content-tables';
import { puzzleContentTopic } from '@product/game-puzzle-shared/content-topic-map';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import {
  exampleReferencedEditions,
  mergeContentSnapshots,
} from './example-query-references';

export const exampleContentBootstrapQuery = defineQuery({
  hydrates: ['client_config'],
  name: 'puzzleContentBootstrap',
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  async run(ctx) {
    return {
      client_config: await ctx.db.query(sql`SELECT * FROM client_config`),
    };
  },
});

export async function exampleContentSnapshot(
  ctx: QueryCtx,
  gameIds: readonly string[]
): Promise<Readonly<Record<string, readonly QueryRow[]>>> {
  const pages = await Promise.all(
    gameIds.flatMap((gameId) => [
      puzzleContentOwned.run(ctx, { gameId, afterId: '' }),
      puzzleContentPublished.run(ctx, { gameId, ...PUBLISHED_PAGE_START }),
      puzzleContentBuiltInPacks.run(ctx, { gameId }),
      puzzleContentAttemptsOwned.run(ctx, {
        gameId,
        beforeAt: '9999-12-31T23:59:59.999Z',
        beforeOrder: Number.MAX_SAFE_INTEGER,
        beforeId: '',
        unfinishedOnly: false,
      }),
    ])
  );
  const base = mergeContentSnapshots([
    ...pages,
    await puzzleDailyResultsOwned.run(ctx, {}),
  ]);
  const copies = await Promise.all(
    (base['puzzle_content_documents'] ?? [])
      .filter((row) => row['owner_id'] === ctx.env.actorId)
      .map((row) =>
        puzzleContentDraftCopies.run(ctx, {
          documentId: String(row['id']),
          afterId: '',
        })
      )
  );
  const positions = await Promise.all(
    (base['puzzle_content_attempts'] ?? []).map((row) =>
      puzzleContentPositionsOwned.run(ctx, {
        attemptId: String(row['id']),
        afterId: '',
      })
    )
  );
  const own = mergeContentSnapshots([base, ...copies, ...positions]);
  return mergeContentSnapshots([
    own,
    ...(await exampleReferencedEditions(ctx, own)),
  ]);
}

export function contentSessionQuery(gameIds: readonly string[]) {
  const first = gameIds[0] ?? '';
  return defineQuery({
    hydrates: CONTENT_TABLES.map((table) => table.name),
    name: 'puzzleContentExample',
    entryChannel: (_params, ctx) => [`user:${ctx.actorId}`, puzzleContentTopic],
    authorize: async (ctx) =>
      Boolean(
        await puzzleContentOwned.authorize?.(ctx, {
          gameId: first,
          afterId: '',
        })
      ) &&
      Boolean(
        await puzzleContentAttemptsOwned.authorize?.(ctx, {
          gameId: first,
          beforeAt: '9999-12-31T23:59:59.999Z',
          beforeOrder: Number.MAX_SAFE_INTEGER,
          beforeId: '',
          unfinishedOnly: false,
        })
      ) &&
      Boolean(
        await puzzleContentPublished.authorize?.(ctx, {
          gameId: first,
          ...PUBLISHED_PAGE_START,
        })
      ),
    run: (ctx) => exampleContentSnapshot(ctx, gameIds),
  });
}
