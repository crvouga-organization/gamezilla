import { expect, test } from 'bun:test';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import sql from '@platform/sql-shared/sql';
import type { MutationCtx } from '@platform/sync-engine-shared/mutations-types';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

async function noTurnGames(): Promise<never> {
  throw new Error('A finished game must not need its rules to be withdrawn');
}

// regression: multiseat-consent-erasure
test.each([
  ['withdraw', (ctx: MutationCtx) => withdrawMultiplayer(ctx, noTurnGames)],
  ['erase', eraseMultiplayer],
] as const)(
  '%s removes every pending agreement from an affected finished round before publishing it',
  async (operation, apply) => {
    const db = await openConformanceDb(MULTIPLAYER_TABLES);
    try {
      await reconcileOutbox(db);
      await db.run(sql`INSERT INTO chess_multiplayer_games
        (id, white_id, black_id, red_id, blue_id, fen, pgn, revision, turn, outcome, reason, paused_at_ms, setup_ready,
          draw_offer_by, rematch_offer_by, draw_votes, rematch_votes)
        VALUES (${'match'}, ${'alice'}, ${'bob'}, ${'carol'}, ${'dave'}, ${'reference:4'}, ${''}, ${4}, ${''}, ${'draw'}, ${'agreement'}, ${null}, ${null},
          ${'alice'}, ${'alice'}, ${'["alice","bob","carol"]'}, ${'["alice","bob","carol"]'})`);
      await db.transaction((tx) =>
        apply({
          tx,
          env: {
            actorId: 'carol',
            deviceId: 'carol-device',
            accountId: null,
            isAnon: false,
            now: () => new Date(1000),
            ...(operation === 'erase'
              ? { serverNow: () => new Date(1000) }
              : {}),
            createId: () => 'erasure-event',
          },
        })
      );
      const rows = await db.query(sql<{
        revision: number;
        draw_offer_by: string;
        rematch_offer_by: string;
        draw_votes: string | null;
        rematch_votes: string | null;
      }>`
        SELECT revision, draw_offer_by, rematch_offer_by, draw_votes, rematch_votes FROM chess_multiplayer_games WHERE id = ${'match'}`);
      expect(rows[0]).toEqual({
        revision: 5,
        draw_offer_by: '',
        rematch_offer_by: '',
        draw_votes: null,
        rematch_votes: null,
      });
      if (operation === 'erase') {
        const events = await db.query(
          sql<{ payload: string }>`SELECT payload FROM outbox_events`
        );
        expect(events).toHaveLength(1);
        expect(events[0]?.payload).not.toContain('carol');
      }
    } finally {
      await db.disconnect();
    }
  }
);
