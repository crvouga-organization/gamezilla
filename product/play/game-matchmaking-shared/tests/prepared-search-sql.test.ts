import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { MutationDb } from '@platform/sync-engine-shared/mutations-types';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import {
  readSearchGateGames,
  utcDayStartMs,
} from '@product/game-matchmaking-shared/reconcile-live-games';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { deviceControlFixture, OLD_CONTROL } from './device-control-fixture';

const again = {
  requestId: `${CASE_NOW_MS}:another`,
  gameId: 'four-people',
  spaceControl: OLD_CONTROL,
} as const;

function recordReads(raw: MutationDb) {
  const reads: string[] = [];
  const tx: MutationDb = {
    query: (q) => {
      reads.push(q.sql.replace(/\s+/g, ' ').trim());
      return raw.query(q);
    },
    run: (q) => raw.run(q),
  };
  return {
    tx: attachRequestReadScope(propagateRequestMeta(raw, tx)),
    reads,
  };
}

test('New opponent shares the owned clock and authorization reads per phase', async () => {
  const { db, env } = await deviceControlFixture();
  try {
    await db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'draw',
      created_at = ${new Date(CASE_NOW_MS).toISOString()}`);
    const day = utcDayStartMs(CASE_NOW_MS);
    for (const phase of ['prepare', 'activate'] as const) {
      const args = { ...again, phase };
      await db.transaction(async (raw) => {
        const { tx, reads } = recordReads(raw);
        search.readAhead?.(tx, args);
        expect(reads).toEqual([]);
        search.readAhead?.(tx, args, env);
        expect(search.prefetchTopics?.(args, env)).toHaveLength(
          phase === 'prepare' ? 0 : 1
        );
        const games = new MultiplayerGameRepository(tx);
        if (phase === 'prepare')
          await games.preparedSearchLimits(env.actorId, day);
        else await readSearchGateGames(tx, env.actorId, day);
        await search.run({ tx, env }, args);
        const gameReads = reads.filter((s) =>
          s.includes('FROM chess_multiplayer_games')
        );
        expect(
          gameReads.filter((s) => s.startsWith('SELECT time_control FROM'))
        ).toHaveLength(1);
        expect(gameReads.filter((s) => s.includes('stand_ins'))).toHaveLength(
          1
        );
        expect(gameReads.some((s) => s.includes('fen'))).toBe(
          phase === 'activate'
        );
        expect(gameReads.some((s) => s.includes('pgn'))).toBe(false);
        expect(
          reads.filter((s) => s.includes('FROM matchmaking_requests'))
        ).toHaveLength(2);
        expect(
          reads.filter((s) => s.includes('FROM chess_opponent_searches'))
        ).toHaveLength(1);
        if (phase === 'prepare') {
          expect(
            reads.some((s) => s.includes('chess_multiplayer_ratings'))
          ).toBe(false);
          expect(await readSearchGateGames(tx, env.actorId, day)).toEqual([
            expect.objectContaining({
              id: again.gameId,
              fen: expect.any(String),
            }),
          ]);
        }
      });
    }
  } finally {
    await db.disconnect();
  }
});

test('the clock cache is isolated by owner and ignores deleted games', async () => {
  const { db, env } = await deviceControlFixture();
  try {
    const repository = new MultiplayerGameRepository(
      attachRequestReadScope(db)
    );
    const missing = { code: 'CHESS_GAME_UNAVAILABLE' };
    expect(await repository.ownedTimeControl(again.gameId, env.actorId)).toBe(
      'four-seat-reference/3+2'
    );
    await expect(
      repository.ownedTimeControl(again.gameId, 'outsider')
    ).rejects.toMatchObject(missing);
    await db.run(
      sql`UPDATE chess_multiplayer_games SET deleted_at = ${new Date(CASE_NOW_MS).toISOString()}`
    );
    const next = new MultiplayerGameRepository(attachRequestReadScope(db));
    await expect(
      next.ownedTimeControl(again.gameId, env.actorId)
    ).rejects.toMatchObject(missing);
  } finally {
    await db.disconnect();
  }
});
