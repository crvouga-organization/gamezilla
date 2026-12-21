import { expect, test } from 'bun:test';
import { abortMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/abort-multiplayer-mutation';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@libs/game-matchmaking-shared-ts/play-multiplayer-move-mutation';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@libs/permissions-shared-ts/world';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { defineTable } from '@pkgs/db-schema-root-shared-ts/define-table';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const billingSubscriptions = defineTable({
  domain: 'billing',
  name: 'billing_subscriptions',
  columns: {
    account_id: 'text',
    status: 'text',
    current_period_end: 'timestamp',
    cancel_at_period_end: 'boolean',
    confirmed_at: 'timestamp',
  },
});

const stubRules: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: (position, uci) =>
    position === 'stub:0' && uci === 'e2e4'
      ? {
          position: 'stub:1',
          history: '1. e4',
          turn: 'black',
          label: 'e4',
          winner: null,
          reason: null,
        }
      : null,
  replay: () => 'stub:0',
  legal: () => ['e2e4'],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: stubRules, capabilities: {} }]);

async function openServerMoveFixture() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    billingSubscriptions,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  const env = {
    ...mutationEnvFor('free account', CASE_NOW_MS),
    turnGames: GAMES,
  };
  const nowIso = env.now().toISOString();
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id,
      created_at, updated_at, deleted_at, ended_at
    ) VALUES (
      ${'space-1'}, ${env.actorId}, ${env.actorId}, ${env.accountId},
      ${nowIso}, ${nowIso}, ${null}, ${null}
    )
  `);
  await seedMultiplayerGame(db, {
    id: 'game-1',
    white_id: env.actorId,
    black_id: 'bob',
    fen: 'stub:0',
    revision: 0,
    turn: env.actorId,
    outcome: 'ongoing',
    time_control: '1d',
    white_ms: 86_400_000,
    black_ms: 86_400_000,
    clock_at_ms: CASE_NOW_MS,
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES (
      ${'player-1'}, ${'game-1'}, ${env.actorId},
      ${nowIso}, ${nowIso}, ${null}
    )
  `);
  await db.run(sql`
    INSERT INTO matchmaking_owners (id, current_id, available)
    VALUES (${env.actorId}, ${null}, ${false}), (${'bob'}, ${null}, ${false})
  `);
  return { db, env };
}

test('a server ongoing multiplayer move reads the game once, skips matchmaking_owners, and pipelines post-update writes', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const statements: string[] = [];
    let inFlightWrites = 0;
    let maxInFlightWrites = 0;
    const tx: MutationDb = {
      query: (q) => {
        statements.push(q.sql.trim());
        return db.query(q);
      },
      run: async (q) => {
        const text = q.sql.trim();
        statements.push(text);
        const postUpdateWrite =
          text.includes('INTO outbox_events') ||
          text.includes('INTO chess_multiplayer_commands');
        if (postUpdateWrite) {
          inFlightWrites += 1;
          maxInFlightWrites = Math.max(maxInFlightWrites, inFlightWrites);
          await Promise.resolve();
        }
        try {
          return await db.run(q);
        } finally {
          if (postUpdateWrite) inFlightWrites -= 1;
        }
      },
    };

    await playMultiplayerMoveMutation.run(
      { tx, env },
      {
        spaceId: 'space-1',
        gameId: 'game-1',
        requestId: 'req-1',
        revision: 0,
        uci: 'e2e4',
      }
    );

    expect(
      statements.filter(
        (text) =>
          text.startsWith('SELECT') && text.includes('chess_multiplayer_games')
      )
    ).toHaveLength(1);
    expect(
      statements.filter((text) => text.includes('matchmaking_owners'))
    ).toEqual([]);
    expect(maxInFlightWrites).toBeGreaterThanOrEqual(2);
  } finally {
    await db.disconnect();
  }
});

test('Abort exactly at the opening deadline commits the missed move and frees both players', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    await db.run(
      sql`UPDATE chess_multiplayer_games SET time_control='5+0', clock_at_ms=${CASE_NOW_MS - 30000} WHERE id='game-1'`
    );
    const args = { spaceId: 'space-1', gameId: 'game-1', requestId: 'abort' };
    await abortMultiplayerMutation.run({ tx: db, env }, args);
    await abortMultiplayerMutation.run({ tx: db, env }, args);
    expect(
      await db.query(
        sql<{
          outcome: string;
          reason: string | null;
        }>`SELECT outcome,reason FROM chess_multiplayer_games`
      )
    ).toEqual([{ outcome: 'aborted', reason: 'first move missed' }]);
    expect(
      await db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_owners WHERE available=${true}`
      )
    ).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

test('playMultiplayerMove overlaps room device-control read with space membership check and reuses readAhead cache', async () => {
  const { db, env } = await openServerMoveFixture();
  try {
    const spaceGate = Promise.withResolvers<void>();
    let roomReadStartedBeforeSpaceResolved = false;
    let spaceResolved = false;
    const queries: string[] = [];
    const scoped: MutationDb = attachRequestReadScope({
      query: async (q) => {
        const text = q.sql.replace(/\s+/g, ' ').trim();
        queries.push(text);
        if (text.includes('LEFT JOIN spaces_users')) {
          await spaceGate.promise;
          spaceResolved = true;
        }
        return db.query(q);
      },
      run: (q) => db.run(q),
    });
    const rooms: RoomServicePort = {
      read: async () => {
        roomReadStartedBeforeSpaceResolved = !spaceResolved;
        spaceGate.resolve();
        return {};
      },
      send: async () => ({ ok: true, state: {} }),
      setAvailability: async () => {},
      disconnect: async () => {},
      sendAndDisconnect: async () => ({ ok: true, state: {} }),
      eraseIdentity: async () => {},
    };
    const moveArgs = {
      spaceId: 'space-1',
      gameId: 'game-1',
      requestId: 'req-overlap',
      revision: 0,
      uci: 'e2e4',
    };
    playMultiplayerMoveMutation.readAhead?.(scoped, moveArgs, undefined);
    await playMultiplayerMoveMutation.run(
      { tx: scoped, env: { ...env, rooms } },
      moveArgs
    );

    expect(roomReadStartedBeforeSpaceResolved).toBe(true);
    expect(
      queries.filter(
        (text) =>
          text.startsWith('SELECT') && text.includes('chess_multiplayer_games')
      )
    ).toHaveLength(1);
    expect(
      queries.filter((text) => text.includes('chess_multiplayer_commands'))
    ).toHaveLength(1);
  } finally {
    await db.disconnect();
  }
});
