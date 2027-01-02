import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { withOutboxCausation } from '@platform/outbox-shared/causation';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { pgnExtends } from '@product/game-matchmaking-shared/live-match-command';
import { multiplayerSpaceQuery } from '@product/game-matchmaking-shared/multiplayer-space-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { publishMatchGame } from '@product/game-matchmaking-shared/publish-match-game';
import {
  base64UrlEncode,
  type ChessHistoryCodecPort,
  STANDARD_START_FEN,
} from '@product/match-history-shared/match-history-codec';
import {
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import {
  MATCH_HISTORY_META,
  META_FLAG,
} from '@product/match-history-shared/match-history-meta';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { billing } from './find-local-fixture';

const ARCHIVED_PAYLOAD = 'AQYHJ2OEECI5iOdsXQ';
const ARCHIVED_META = 70369285769745n;
const SCHOLARS_FINAL_FEN =
  'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
const SCHOLARS_SAN = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
const ARCHIVE_TEMP_KEYS = ['mh_m', 'mh_p', 'mh_w', 'mh_b'] as const;
const MATCH_STAMP = '2026-12-10T00:00:00.000Z';

function scholarsCodecPort(onDecode: () => void): ChessHistoryCodecPort {
  return {
    version: 1,
    encode: () => ({
      ok: false,
      error: { code: 'unused', message: 'unused in read test' },
    }),
    decode: (bytes) => {
      expect(base64UrlEncode(bytes)).toBe(ARCHIVED_PAYLOAD);
      onDecode();
      return {
        ok: true,
        value: {
          version: 1,
          startFen: STANDARD_START_FEN,
          finalFen: SCHOLARS_FINAL_FEN,
          moves: SCHOLARS_SAN.map((san) => ({
            uci: san,
            san,
            beforeFen: STANDARD_START_FEN,
            afterFen: SCHOLARS_FINAL_FEN,
          })),
          remainingClocksMs: null,
          clockResolutionPolicy: 'replay-only',
          moveByteLength: 4,
          clockByteLength: 5,
        },
      };
    },
  };
}

function queryCtxFor(
  db: Awaited<ReturnType<typeof openConformanceDb>>,
  actorId: string
): QueryCtx {
  return {
    db: attachRequestReadScope({
      query: (q) => db.query(sql<Record<string, unknown>>`${q}`),
    }),
    env: {
      actorId,
      accountId: actorId,
      deviceId: `${actorId}-dev`,
      isAnon: false,
      now: () => new Date(MATCH_STAMP),
    },
  };
}

async function seedSpaceDb() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...SPACES_TABLES,
    ...FRIENDS_TABLES,
    billing,
  ]);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('bob', 'bob', 'bob', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id)
    VALUES ('space-live', 'alice', 'alice'),
      ('space-done', 'bob', 'bob')
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, outcome, reason, created_at, updated_at)
    VALUES
      ('live-1', 'live-1', 'alice', 'bob', ${STANDARD_START_FEN}, '', 'ongoing', NULL, ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('archived-1', 'archived-1', 'alice', 'bob', ${SCHOLARS_FINAL_FEN}, '', 'white', 'checkmate', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, owner_id, game_id, created_at, updated_at)
    VALUES ('p-live', 'alice', 'live-1', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('p-done', 'bob', 'archived-1', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO match_history (id, white_id, black_id, meta, payload, created_at, updated_at)
    VALUES ('archived-1', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  return db;
}

function expectNoArchiveColumns(rows: readonly Record<string, unknown>[]) {
  for (const row of rows) {
    for (const key of ARCHIVE_TEMP_KEYS) expect(key in row).toBe(false);
  }
}

test('chessMultiplayerSpace hydrates archived PGN, strips temporary columns, and skips codec for ongoing games', async () => {
  const db = await seedSpaceDb();
  let loads = 0;
  let decodes = 0;
  registerChessHistoryCodecLoader(async () => {
    loads += 1;
    return scholarsCodecPort(() => {
      decodes += 1;
    });
  });
  try {
    const liveGames =
      (
        await multiplayerSpaceQuery.run(queryCtxFor(db, 'alice'), {
          spaceId: 'space-live',
        })
      )['chess_multiplayer_games'] ?? [];
    expect(liveGames).toHaveLength(1);
    expect(liveGames[0]?.['pgn']).toBe('');
    expectNoArchiveColumns(liveGames);
    expect(loads).toBe(0);

    const archivedGames =
      (
        await multiplayerSpaceQuery.run(queryCtxFor(db, 'bob'), {
          spaceId: 'space-done',
        })
      )['chess_multiplayer_games'] ?? [];
    expect(archivedGames).toHaveLength(1);
    const pgn = String(archivedGames[0]?.['pgn'] ?? '');
    expect(pgn).toContain('[White "alice"]');
    expect(pgn).toContain('[Black "bob"]');
    expect(pgn).toContain('[Result "1-0"]');
    for (const san of SCHOLARS_SAN) expect(pgn).toContain(san);
    expectNoArchiveColumns(archivedGames);
    expect(loads).toBe(1);
    expect(decodes).toBe(1);
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

async function seedArchiveBranchDb() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...SPACES_TABLES,
    ...FRIENDS_TABLES,
    billing,
  ]);
  await db.run(sql`
    INSERT INTO profile (id, username, username_norm, created_at, updated_at)
    VALUES ('alice', 'alice', 'alice', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('bob', 'bob', 'bob', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  // One player row per owner (owner_id is unique) and the space query
  // only surfaces games whose player row belongs to the space host,
  // so each branch gets its own space.
  await db.run(sql`
    INSERT INTO spaces (id, host_id, host_member_id)
    VALUES ('space-fen-only', 'alice', 'alice'),
      ('space-both-empty', 'bob', 'bob')
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, outcome, reason, created_at, updated_at)
    VALUES
      ('fen-only', 'fen-only', 'alice', 'bob', '', 'stale-pgn', 'white', 'checkmate', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('both-empty', 'both-empty', 'alice', 'bob', '', '', 'white', 'checkmate', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO chess_multiplayer_players (id, owner_id, game_id, created_at, updated_at)
    VALUES ('p-fen-only', 'alice', 'fen-only', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('p-both-empty', 'bob', 'both-empty', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO match_history (id, white_id, black_id, meta, payload, created_at, updated_at)
    VALUES ('fen-only', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('both-empty', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  return db;
}

test('chessMultiplayerSpace hydrates settled games missing only fen, or both fen and pgn', async () => {
  const db = await seedArchiveBranchDb();
  let loads = 0;
  let decodes = 0;
  registerChessHistoryCodecLoader(async () => {
    loads += 1;
    return scholarsCodecPort(() => {
      decodes += 1;
    });
  });
  try {
    const fenOnlyGames =
      (
        await multiplayerSpaceQuery.run(queryCtxFor(db, 'alice'), {
          spaceId: 'space-fen-only',
        })
      )['chess_multiplayer_games'] ?? [];
    expect(fenOnlyGames).toHaveLength(1);
    const fenOnly = fenOnlyGames[0];
    expect(fenOnly?.['fen']).toBe(SCHOLARS_FINAL_FEN);
    expect(fenOnly?.['pgn']).toBe('stale-pgn');
    expectNoArchiveColumns([fenOnly as Record<string, unknown>]);

    const bothEmptyGames =
      (
        await multiplayerSpaceQuery.run(queryCtxFor(db, 'bob'), {
          spaceId: 'space-both-empty',
        })
      )['chess_multiplayer_games'] ?? [];
    expect(bothEmptyGames).toHaveLength(1);
    const bothEmpty = bothEmptyGames[0];
    expect(bothEmpty?.['fen']).toBe(SCHOLARS_FINAL_FEN);
    expect(String(bothEmpty?.['pgn'] ?? '')).toContain('4. Qxf7# 1-0');
    expectNoArchiveColumns([bothEmpty as Record<string, unknown>]);
    expect(loads).toBe(1);
    expect(decodes).toBe(2);
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

test('chessMultiplayerSession never emits duplicate archived stubs for bookmark.open or changedBehind erasure', async () => {
  const db = await seedSpaceDb();
  registerChessHistoryCodecLoader(async () => scholarsCodecPort(() => {}));
  try {
    const opened =
      (
        await multiplayerSessionQuery.run(
          {
            ...queryCtxFor(db, 'bob'),
            bookmark: {
              mark: '2026-12-20T00:00:00.000Z',
              open: ['archived-1'],
              changedBehind: false,
            },
          },
          {}
        )
      )['chess_multiplayer_games'] ?? [];
    expect(opened).toHaveLength(1);
    expect(opened[0]?.['id']).toBe('archived-1');
    expect(String(opened[0]?.['pgn'] ?? '')).toContain('4. Qxf7# 1-0');

    const baseMeta = MATCH_HISTORY_META.unpack(ARCHIVED_META);
    if (baseMeta === null) throw new Error('expected valid meta');
    const erasedMeta = MATCH_HISTORY_META.pack({
      ...baseMeta,
      flags: baseMeta.flags | META_FLAG.erasedWhite,
    });
    await db.run(sql`
      UPDATE chess_multiplayer_games SET white_id = 'deleted:archived-1:white'
      WHERE id = 'archived-1'
    `);
    await db.run(sql`
      UPDATE match_history SET white_id = NULL, meta = ${erasedMeta}
      WHERE id = 'archived-1'
    `);

    const behind =
      (
        await multiplayerSessionQuery.run(
          {
            ...queryCtxFor(db, 'bob'),
            bookmark: {
              mark: '2026-12-20T00:00:00.000Z',
              open: [],
              changedBehind: true,
            },
          },
          {}
        )
      )['chess_multiplayer_games'] ?? [];
    expect(behind).toHaveLength(1);
    expect(behind[0]?.['id']).toBe('archived-1');
    expect(String(behind[0]?.['pgn'] ?? '')).toContain('4. Qxf7# 1-0');
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

test('pgnExtends ignores differing PGN header blocks while rejecting divergent moves', () => {
  const live =
    '[Event "?"]\n[Site "?"]\n[White "?"]\n[Black "?"]\n[Result "*"]\n\n1. e4 e5 *';
  const archived =
    '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0';
  expect(pgnExtends(live, archived)).toBe(true);
  expect(pgnExtends(live.replace('e4 e5', 'd4 d5'), archived)).toBe(false);
  expect(pgnExtends(live, '')).toBe(false);
});

test('settled rematch publish hydrates archived PGN when chess_multiplayer_games.pgn is empty', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingOwners,
  ]);
  registerChessHistoryCodecLoader(async () => scholarsCodecPort(() => {}));
  try {
    await reconcileOutbox(db);
    await db.run(sql`
      INSERT INTO chess_multiplayer_games
        (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control, stakes, created_at, updated_at)
      VALUES
        ('archived-1', 'archived-1', 'alice', 'bob', ${SCHOLARS_FINAL_FEN}, '', 7, '', 'white', 'checkmate', '5+0', 'casual', ${MATCH_STAMP}, ${MATCH_STAMP})
    `);
    await db.run(sql`
      INSERT INTO match_history (id, white_id, black_id, meta, payload, created_at, updated_at)
      VALUES ('archived-1', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP})
    `);
    const [raw] = await db.query(
      sql<Parameters<MultiplayerGameRepository['save']>[0]>`
        SELECT * FROM chess_multiplayer_games WHERE id = 'archived-1'`
    );
    if (raw === undefined) throw new Error('missing seeded match');
    const repo = new MultiplayerGameRepository(db);
    await repo.save(
      raw,
      { ...raw, revision: 8, rematch_offer_by: 'bob' },
      Date.parse(MATCH_STAMP),
      {
        server: true,
        publish: {
          createId: () => 'evt-rematch',
          serverNow: () => new Date(MATCH_STAMP),
        },
      }
    );
    const [event] = await db.query(
      sql<{
        payload: string;
      }>`SELECT payload FROM outbox_events WHERE id = 'evt-rematch'`
    );
    expect(String(event?.payload ?? '')).toContain('4. Qxf7# 1-0');
    const [stub] = await db.query(
      sql<{
        pgn: string;
      }>`SELECT pgn FROM chess_multiplayer_games WHERE id = 'archived-1'`
    );
    expect(stub?.pgn).toBe('');
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

async function seedArchivedPairDb() {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingWaiting,
  ]);
  await reconcileOutbox(db);
  await db.run(sql`
    INSERT INTO chess_multiplayer_games
      (id, match_id, white_id, black_id, fen, pgn, revision, turn, outcome, reason, time_control, stakes, rematch_offer_by, created_at, updated_at)
    VALUES
      ('arch-affected', 'arch-affected', 'alice', 'bob', ${SCHOLARS_FINAL_FEN}, '', 7, '', 'white', 'checkmate', '5+0', 'casual', 'bob', ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('arch-clean', 'arch-clean', 'alice', 'bob', ${SCHOLARS_FINAL_FEN}, '', 7, '', 'white', 'checkmate', '5+0', 'casual', '', ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  await db.run(sql`
    INSERT INTO match_history (id, white_id, black_id, meta, payload, created_at, updated_at)
    VALUES
      ('arch-affected', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP}),
      ('arch-clean', 'alice', 'bob', ${Number(ARCHIVED_META)}, ${ARCHIVED_PAYLOAD}, ${MATCH_STAMP}, ${MATCH_STAMP})
  `);
  let evtSeq = 0;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'alice-dev',
    isAnon: false,
    now: () => new Date(MATCH_STAMP),
    serverNow: () => new Date(MATCH_STAMP),
    createId: () => `evt-${String(++evtSeq)}`,
  };
  return { db, env };
}

test('captured row image stays hydrated on unhydrated settled save and publishMatchGame', async () => {
  const { db, env } = await seedArchivedPairDb();
  registerChessHistoryCodecLoader(async () => scholarsCodecPort(() => {}));
  try {
    const rawWrap = wrapMutationDb(db, env);
    const rawTx = withOutboxCausation(rawWrap.tx, '["alice","raw-save"]');
    const [raw] = await db.query(
      sql<Parameters<MultiplayerGameRepository['save']>[0]>`
        SELECT * FROM chess_multiplayer_games WHERE id = 'arch-clean'`
    );
    if (raw === undefined) throw new Error('missing arch-clean');
    await new MultiplayerGameRepository(rawTx).save(
      raw,
      { ...raw, revision: 8, rematch_offer_by: 'bob' },
      Date.parse(MATCH_STAMP),
      { server: true }
    );
    const rawRow = rawWrap
      .getCapture()
      .images['chess_multiplayer_games']?.find((r) => r['id'] === 'arch-clean');
    expect(String(rawRow?.['pgn'])).toContain('4. Qxf7# 1-0');

    const publishWrap = wrapMutationDb(db, env);
    const publishTx = withOutboxCausation(
      publishWrap.tx,
      '["alice","end-rematch"]'
    );
    const [updated] = await publishTx.query(
      sql<Parameters<typeof publishMatchGame>[1]>`
        UPDATE chess_multiplayer_games SET rematch_offer_by = '', revision = revision + 1
        WHERE id = 'arch-clean' RETURNING *`
    );
    if (updated === undefined) throw new Error('missing updated row');
    await publishMatchGame({ tx: publishTx, env }, updated);
    const pubRow = publishWrap
      .getCapture()
      .images['chess_multiplayer_games']?.find((r) => r['id'] === 'arch-clean');
    expect(String(pubRow?.['pgn'])).toContain('4. Qxf7# 1-0');
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

test('withdrawMultiplayer and eraseMultiplayer keep captured archived PGN hydrated and skip unaffected rows on withdraw', async () => {
  const { db, env } = await seedArchivedPairDb();
  registerChessHistoryCodecLoader(async () => scholarsCodecPort(() => {}));
  try {
    const withdrawWrap = wrapMutationDb(db, env);
    const withdrawTx = withOutboxCausation(
      withdrawWrap.tx,
      '["alice","withdraw"]'
    );
    await withdrawMultiplayer({ tx: withdrawTx, env }, () =>
      Promise.reject(new Error('unused'))
    );
    const withdrawImages =
      withdrawWrap.getCapture().images['chess_multiplayer_games'] ?? [];
    expect(withdrawImages.map((r) => r['id'])).toEqual(['arch-affected']);
    expect(String(withdrawImages[0]?.['pgn'])).toContain('4. Qxf7# 1-0');

    const eraseWrap = wrapMutationDb(db, env);
    const eraseTx = withOutboxCausation(eraseWrap.tx, '["alice","erase"]');
    await eraseMultiplayer({ tx: eraseTx, env });
    const eraseImages =
      eraseWrap.getCapture().images['chess_multiplayer_games'] ?? [];
    expect(eraseImages.map((r) => r['id']).sort()).toEqual([
      'arch-affected',
      'arch-clean',
    ]);
    for (const row of eraseImages) {
      expect(String(row['pgn'])).toContain('4. Qxf7# 1-0');
    }

    const stubs = await db.query(
      sql<{ id: string; pgn: string }>`
        SELECT id, pgn FROM chess_multiplayer_games ORDER BY id`
    );
    expect(stubs).toEqual([
      { id: 'arch-affected', pgn: '' },
      { id: 'arch-clean', pgn: '' },
    ]);
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});
