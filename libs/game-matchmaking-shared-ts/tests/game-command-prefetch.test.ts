import { expect, test } from 'bun:test';
import { abortMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from '@libs/game-matchmaking-shared-ts/choose-multiplayer-setup-mutation';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from '@libs/game-matchmaking-shared-ts/multiplayer-draw-mutations';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { multiplayerTopicsForGameId } from '@libs/game-matchmaking-shared-ts/multiplayer-topics';
import { playMultiplayerMoveMutation } from '@libs/game-matchmaking-shared-ts/play-multiplayer-move-mutation';
import { resignMultiplayerMutation } from '@libs/game-matchmaking-shared-ts/resign-multiplayer-mutation';
import { settleMultiplayerClockMutation } from '@libs/game-matchmaking-shared-ts/settle-multiplayer-clock-mutation';
import { MULTIPLAYER_TOPIC_MAP } from '@libs/game-matchmaking-shared-ts/topic-map';
import { CASE_NOW_MS } from '@libs/permissions-shared-ts/people';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import { attachRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';
import sql from '@pkgs/sql-root-shared-ts/sql';
import type { MutationDb } from '@pkgs/sync-engine-shared-ts/mutations-types';
import { seedMultiplayerGame } from './seed-multiplayer-game';

const AUTH = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'dev-1',
  isAnon: false,
} as const;

async function openFixture() {
  const db = await openConformanceDb([...SPACES_TABLES, ...MULTIPLAYER_TABLES]);
  const nowIso = new Date(CASE_NOW_MS).toISOString();
  await db.run(sql`
    INSERT INTO spaces (
      id, host_id, host_member_id, host_account_id,
      created_at, updated_at, deleted_at, ended_at
    ) VALUES
      ('space-1', 'alice', 'alice', 'alice', ${nowIso}, ${nowIso}, NULL, NULL),
      ('space-ended', 'bob', 'bob', 'bob', ${nowIso}, ${nowIso}, NULL, ${nowIso})
  `);
  await seedMultiplayerGame(db, {
    id: 'game-1',
    white_id: 'alice',
    black_id: 'bob',
    fen: 'stub:0',
    revision: 0,
    turn: 'alice',
    outcome: 'ongoing',
    time_control: '1d',
    white_ms: 86_400_000,
    black_ms: 86_400_000,
    clock_at_ms: CASE_NOW_MS,
  });
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (
      id, game_id, owner_id, created_at, updated_at, deleted_at
    ) VALUES
      ('p-1', 'game-1', 'alice', ${nowIso}, ${nowIso}, NULL),
      ('p-2', 'game-1', 'bob', ${nowIso}, ${nowIso}, NULL)
  `);
  return db;
}

const BASE_ARGS = {
  spaceId: 'space-1',
  gameId: 'game-1',
  requestId: 'req-1',
} as const;

test('game command mutations prefetch reads and cache command receipts', async () => {
  const db = await openFixture();
  try {
    const queries: string[] = [];
    const baseTx: MutationDb = {
      query: (q) => {
        queries.push(q.sql.trim());
        return db.query(q);
      },
      run: (q) => db.run(q),
    };
    const scoped = attachRequestReadScope(baseTx);

    playMultiplayerMoveMutation.readAhead?.(
      scoped,
      { ...BASE_ARGS, revision: 0, uci: 'e2e4' },
      undefined
    );
    expect(queries).toHaveLength(1);

    playMultiplayerMoveMutation.readAhead?.(
      scoped,
      { ...BASE_ARGS, revision: 0, uci: 'e2e4' },
      AUTH
    );
    const receiptBefore = queries.length;
    expect(
      await new MultiplayerGameRepository(scoped).readReceipt('alice', 'req-1')
    ).toBeUndefined();
    expect(queries.length).toBe(receiptBefore);

    settleMultiplayerClockMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
    chooseMultiplayerSetupMutation.readAhead?.(
      scoped,
      { ...BASE_ARGS, setup: 'setup-a' },
      AUTH
    );
    offerMultiplayerDrawMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
    acceptMultiplayerDrawMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
    declineMultiplayerDrawMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
    resignMultiplayerMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
    abortMultiplayerMutation.readAhead?.(scoped, BASE_ARGS, AUTH);
  } finally {
    await db.disconnect();
  }
});

test('game command mutations declare matching topic prefetches', () => {
  const prefetchSets = [
    playMultiplayerMoveMutation.prefetchTopics?.(
      { ...BASE_ARGS, revision: 0, uci: 'e2e4' },
      AUTH
    ),
    settleMultiplayerClockMutation.prefetchTopics?.(BASE_ARGS, AUTH),
    chooseMultiplayerSetupMutation.prefetchTopics?.(
      { ...BASE_ARGS, setup: 'setup-a' },
      AUTH
    ),
    offerMultiplayerDrawMutation.prefetchTopics?.(BASE_ARGS, AUTH),
    declineMultiplayerDrawMutation.prefetchTopics?.(BASE_ARGS, AUTH),
  ];
  for (const entries of prefetchSets) {
    expect(entries).toHaveLength(2);
    const gameEntry = entries?.[0];
    const cmdEntry = entries?.[1];
    expect(gameEntry?.match?.({ id: 'game-1' })).toBe(true);
    expect(gameEntry?.match?.({ id: 'other' })).toBe(false);
    expect(cmdEntry?.match?.({ owner_id: 'alice' })).toBe(true);
    expect(cmdEntry?.match?.({ owner_id: 'bob' })).toBe(false);
  }
});

test('multiplayerTopicsForGameId and topic-map resolve topics from a game id alone', async () => {
  const db = await openFixture();
  try {
    expect(await multiplayerTopicsForGameId('game-1', undefined)).toEqual([]);
    expect(await multiplayerTopicsForGameId('', db)).toEqual([]);
    const topics = await MULTIPLAYER_TOPIC_MAP.chess_multiplayer_games.topics(
      { id: 'game-1' },
      AUTH,
      db
    );
    expect([...topics].sort()).toEqual([
      'room:space-1',
      'user:alice',
      'user:bob',
    ]);
  } finally {
    await db.disconnect();
  }
});
