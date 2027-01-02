import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import {
  type ArchivableMultiplayerGame,
  hydrateArchivedGameRowsAsync,
  hydrateSettledGamePgn,
  readAndPrepareEnd,
  settledRowCompaction,
} from '@product/match-history-shared/match-history-archive';
import type { ChessHistoryCodecPort } from '@product/match-history-shared/match-history-codec';
import {
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import { decodeUnionSessionGameRow } from '@product/match-history-shared/match-history-sql';
import { MATCH_HISTORY_DOMAIN } from '@product/match-history-shared/match-history-tables';
import { buildOnlineMatchHistoryRow } from '@product/match-history-shared/match-history-writer';
import { openConformanceDb } from '@product/permissions-shared/world';

const NOW_ISO = '2027-01-01T12:00:00.000Z';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4_FEN =
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E4_E5_FEN =
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

const TEST_CHESS_CODEC: ChessHistoryCodecPort = {
  version: 1,
  encode: () => ({ ok: true, value: new Uint8Array([1, 2, 3]) }),
  encodeFromPgn: ({ pgn }) => ({
    ok: true,
    value: new TextEncoder().encode(pgn),
  }),
  decode: () => ({
    ok: true,
    value: {
      version: 1,
      startFen: START_FEN,
      finalFen: AFTER_E4_E5_FEN,
      moves: [
        {
          uci: 'e2e4',
          san: 'e4',
          beforeFen: START_FEN,
          afterFen: AFTER_E4_FEN,
        },
        {
          uci: 'e7e5',
          san: 'e5',
          beforeFen: AFTER_E4_FEN,
          afterFen: AFTER_E4_E5_FEN,
        },
      ],
      remainingClocksMs: null,
      clockResolutionPolicy: 'replay-only',
      moveByteLength: 2,
      clockByteLength: 0,
    },
  }),
};

const TABLES = [
  defineTable({
    domain: MATCH_HISTORY_DOMAIN,
    name: 'match_history',
    columns: {
      white_id: 'text',
      black_id: 'text',
      rematch_of: 'text',
      meta: 'integer',
      ratings: 'integer',
      payload: 'text',
    },
    indexes: [
      ['white_id', 'created_at'],
      ['black_id', 'created_at'],
    ],
  }),
  defineTable({
    domain: MATCH_HISTORY_DOMAIN,
    name: 'match_history_extra_seats',
    columns: {
      match_id: 'text',
      owner_id: 'text',
      seat: 'integer',
      ended_at: 'timestamp',
    },
    uniqueIndexes: [['match_id', 'seat']],
    indexes: [['owner_id', 'ended_at']],
  }),
  defineTable({
    domain: 'chess',
    name: 'chess_multiplayer_games',
    columns: { turn_times: 'text' },
  }),
] as const;

const RATED_CHESS_GAME: ArchivableMultiplayerGame = {
  id: 'm-compact-rated',
  white_id: 'alice',
  black_id: 'bob',
  red_id: null,
  blue_id: null,
  rematch_of: null,
  fen: AFTER_E4_E5_FEN,
  pgn: '1. e4 e5',
  revision: 2,
  outcome: 'white',
  winners: null,
  reason: 'resignation',
  time_control: '5+0',
  stand_ins: null,
  white_rating: '1500?',
  black_rating: '1480',
  white_rating_diff: 14,
  black_rating_diff: -14,
};

function compactRow(
  game: ArchivableMultiplayerGame
): ArchivableMultiplayerGame {
  return {
    ...game,
    fen: '',
    pgn: '',
    reason: null,
    white_rating: null,
    black_rating: null,
    white_rating_diff: null,
    black_rating_diff: null,
  };
}

function expectRecoveredFields(
  actual: Readonly<Record<string, unknown>> | undefined,
  expected: ArchivableMultiplayerGame
): void {
  expect(actual?.['fen']).toBe(expected.fen);
  expect(String(actual?.['pgn'])).toContain('1. e4 e5');
  expect(actual?.['reason']).toBe(expected.reason);
  expect(actual?.['white_rating']).toBe(expected.white_rating);
  expect(actual?.['black_rating']).toBe(expected.black_rating);
  expect(actual?.['white_rating_diff']).toBe(expected.white_rating_diff);
  expect(actual?.['black_rating_diff']).toBe(expected.black_rating_diff);
}

function archiveInputFor(game: ArchivableMultiplayerGame, stakes: string) {
  return {
    id: game.id,
    whiteId: game.white_id,
    blackId: game.black_id,
    fen: game.fen,
    pgn: game.pgn,
    outcome: 'white' as const,
    reason: game.reason,
    timeControl: game.time_control,
    stakes,
    whiteRating: game.white_rating,
    blackRating: game.black_rating,
    whiteRatingDiff: game.white_rating_diff,
    blackRatingDiff: game.black_rating_diff,
    endedAtIso: NOW_ISO,
  };
}

async function readArchiveRow(
  db: Awaited<ReturnType<typeof openConformanceDb>>,
  id: string
) {
  const [mh] = await db.query(
    sql<{
      meta: number;
      ratings: number | null;
      payload: string;
      white_id: string | null;
      black_id: string | null;
    }>`SELECT meta, ratings, payload, white_id, black_id FROM match_history WHERE id = ${id}`
  );
  return mh;
}

test('settledRowCompaction clears only provably lossless fields and every reader recovers them identically', async () => {
  registerChessHistoryCodecLoader(() => Promise.resolve(TEST_CHESS_CODEC));
  const db = await openConformanceDb([...TABLES]);
  try {
    const prepared = await readAndPrepareEnd(db, RATED_CHESS_GAME, {
      turnTime: undefined,
      isDaily: false,
      stakes: 'rated',
      nowMs: Date.parse(NOW_ISO),
      knownTurnTimes: null,
      toClocks: () => undefined,
    });
    expect(prepared.writesArchive).toBe(true);
    expect(prepared.compaction).toEqual({
      fen: true,
      reason: true,
      ratings: true,
    });
    expect((await prepared.archive())?.()).toContain('1. e4 e5');

    const compacted = compactRow(RATED_CHESS_GAME);
    expectRecoveredFields(
      await hydrateSettledGamePgn(db, compacted),
      RATED_CHESS_GAME
    );

    const mh = await readArchiveRow(db, RATED_CHESS_GAME.id);
    const [viaSpace] = await hydrateArchivedGameRowsAsync([
      {
        ...compacted,
        mh_m: mh?.meta,
        mh_r: mh?.ratings,
        mh_p: mh?.payload,
        mh_w: mh?.white_id,
        mh_b: mh?.black_id,
      },
    ]);
    expectRecoveredFields(viaSpace, RATED_CHESS_GAME);
    expect('mh_r' in (viaSpace ?? {})).toBe(false);

    const viaUnion = decodeUnionSessionGameRow(
      {
        ...compacted,
        reason: '',
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
        deleted_at: null,
        mh_m: mh?.meta,
        mh_r: mh?.ratings,
        mh_p: mh?.payload,
        mh_begun: 1,
      },
      TEST_CHESS_CODEC
    );
    expectRecoveredFields(viaUnion, RATED_CHESS_GAME);
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});

test('settledRowCompaction refuses to clear unrecoverable casual ratings or unlisted reasons', () => {
  const casual: ArchivableMultiplayerGame = {
    ...RATED_CHESS_GAME,
    id: 'm-casual',
    white_rating: '1500?',
    black_rating: '',
    white_rating_diff: null,
    black_rating_diff: null,
  };
  const casualRow = buildOnlineMatchHistoryRow(
    archiveInputFor(casual, 'casual'),
    TEST_CHESS_CODEC
  );
  expect(settledRowCompaction(casual, casualRow, TEST_CHESS_CODEC)).toEqual({
    fen: true,
    reason: true,
    ratings: false,
  });

  const unlisted: ArchivableMultiplayerGame = {
    ...RATED_CHESS_GAME,
    id: 'm-unlisted',
    reason: 'custom-unlisted-reason',
  };
  const unlistedRow = buildOnlineMatchHistoryRow(
    archiveInputFor(unlisted, 'rated'),
    TEST_CHESS_CODEC
  );
  expect(settledRowCompaction(unlisted, unlistedRow, TEST_CHESS_CODEC)).toEqual(
    {
      fen: true,
      reason: false,
      ratings: true,
    }
  );
});
