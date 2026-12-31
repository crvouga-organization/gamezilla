import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  base64UrlDecode,
  base64UrlEncode,
  decodeGenericHistoryPayload,
  decodeMatchHistoryPayload,
  encodeGenericHistoryPayload,
  exportMatchHistoryRecord,
} from '@product/game-matchmaking-shared/match-history-codec';
import {
  DELETED_ACCOUNT_LABEL,
  erasedSeatFlag,
  gameKindCodeOf,
  META_FLAG,
  metaHasErasedSeat,
  packMatchHistoryMeta,
  packMatchHistoryRatings,
  reasonCodeOf,
  standInsFlagMask,
  timeControlCodeOf,
  timeControlFromCode,
  unpackMatchHistoryMeta,
  unpackMatchHistoryRatings,
  winnersFlagMask,
} from '@product/game-matchmaking-shared/match-history-meta';
import {
  eraseMatchHistory,
  MATCH_HISTORY_TOPIC_MAP,
  normalizeMatchHistoryRow,
} from '@product/game-matchmaking-shared/match-history-sql';
import { MATCH_HISTORY_TABLES } from '@product/game-matchmaking-shared/match-history-tables';
import { multiplayerSessionQuery } from '@product/game-matchmaking-shared/multiplayer-session-query';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MULTIPLAYER_TOPIC_MAP } from '@product/game-matchmaking-shared/topic-map';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const NOW_ISO = '2026-12-30T12:00:00.000Z';

function envFor(actorId: string): MutationEnv {
  return {
    actorId,
    accountId: actorId,
    deviceId: `${actorId}-dev`,
    isAnon: false,
    now: () => new Date(NOW_ISO),
    serverNow: () => new Date(NOW_ISO),
    createId: () => 'id-1',
  };
}

test('meta bit-pack round-trips within JS safe integer precision', () => {
  const flags =
    META_FLAG.rated |
    META_FLAG.clocksRounded |
    META_FLAG.whiteProvisional |
    winnersFlagMask(['white', 'red']) |
    standInsFlagMask(['blue']);
  const packed = packMatchHistoryMeta({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: timeControlCodeOf('5+3'),
    outcome: 'draw',
    reasonCode: reasonCodeOf('agreement'),
    flags,
  });
  expect(Number.isSafeInteger(packed)).toBe(true);
  expect(packed).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  expect(unpackMatchHistoryMeta(String(packed))).toEqual({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: timeControlCodeOf('5+3'),
    outcome: 'draw',
    reasonCode: reasonCodeOf('agreement'),
    flags,
  });
  expect(timeControlFromCode(timeControlCodeOf('10+17'))).toBe('10+17');
  expect(timeControlFromCode(timeControlCodeOf('3d'))).toBe('3d');
  expect(timeControlFromCode(timeControlCodeOf(null))).toBeNull();
});

test('ratings bit-pack round-trips signed deltas and null casual games', () => {
  const packed = packMatchHistoryRatings({
    whiteBefore: 1520,
    whiteDiff: -18,
    blackBefore: 1495,
    blackDiff: 18,
  });
  expect(packed).not.toBeNull();
  expect(Number.isSafeInteger(packed)).toBe(true);
  expect(unpackMatchHistoryRatings(String(packed))).toEqual({
    whiteBefore: 1520,
    whiteDiff: -18,
    blackBefore: 1495,
    blackDiff: 18,
  });
  expect(packMatchHistoryRatings(null)).toBeNull();
  expect(unpackMatchHistoryRatings(null)).toBeNull();
});

test('base64url round-trips and rejects malformed text', () => {
  const sample = Uint8Array.from([0, 1, 62, 63, 127, 128, 254, 255]);
  const encoded = base64UrlEncode(sample);
  expect(encoded).not.toMatch(/[+/=]/);
  expect(base64UrlDecode(encoded)).toEqual(sample);
  expect(base64UrlDecode('a')).toBeNull();
  expect(base64UrlDecode('****')).toBeNull();
});

test('generic payload omits player identifiers and rejects bad versions', () => {
  const encoded = encodeGenericHistoryPayload({
    v: 1,
    g: 'quoridor',
    m: ['e2e3', 'e8e7'],
    c: [60_000, 58_500],
  });
  expect(decodeGenericHistoryPayload(encoded)).toEqual({
    kind: 'generic',
    version: 1,
    gameId: 'quoridor',
    moves: ['e2e3', 'e8e7'],
    remainingClocksMs: [60_000, 58_500],
  });
  expect(() =>
    encodeGenericHistoryPayload({
      v: 1,
      g: 'quoridor',
      m: [],
      r: { white_id: 1 } as unknown as Record<string, number>,
    })
  ).toThrow();
  expect(decodeGenericHistoryPayload('{"v":9,"g":"x","m":[]}')).toMatchObject({
    kind: 'error',
    code: 'unsupported-version',
  });
});

test('topic map detects erased meta bits and legacy deleted prefix', () => {
  const erasedMeta = packMatchHistoryMeta({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: erasedSeatFlag('white'),
  });
  const liveMeta = packMatchHistoryMeta({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: 0,
  });
  expect(metaHasErasedSeat(String(erasedMeta))).toBe(true);
  expect(metaHasErasedSeat(String(liveMeta))).toBe(false);
  expect(
    MATCH_HISTORY_TOPIC_MAP.match_history.reachesBehindBookmarks({
      meta: String(erasedMeta),
    })
  ).toBe(true);
  expect(
    MULTIPLAYER_TOPIC_MAP.chess_multiplayer_games.reachesBehindBookmarks?.({
      white_id: 'deleted:m1:white',
    })
  ).toBe(true);
});

test('dual-read session query returns legacy and compact rows only', async () => {
  const db = await openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
  ]);
  try {
    const onlineMeta = packMatchHistoryMeta({
      codecVersion: 1,
      gameKind: 'quoridor',
      timeControlId: timeControlCodeOf('5+0'),
      outcome: 'white',
      reasonCode: reasonCodeOf('completed'),
      flags: META_FLAG.rated,
    });
    const friendMeta = packMatchHistoryMeta({
      codecVersion: 1,
      gameKind: 'quoridor',
      timeControlId: 0,
      outcome: 'black',
      reasonCode: reasonCodeOf('completed'),
      flags: META_FLAG.friendSpace,
    });
    const payload = encodeGenericHistoryPayload({
      v: 1,
      g: 'quoridor',
      m: ['e2e3'],
    });
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, created_at, updated_at, white_id, black_id, fen, pgn, outcome)
      VALUES ('legacy-1', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', 'f', '', 'white')`);
    await db.run(sql`INSERT INTO match_history
      (id, created_at, updated_at, white_id, black_id, meta, ratings, payload)
      VALUES ('mh-online', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${onlineMeta}, NULL, ${payload}),
             ('mh-friend', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${friendMeta}, NULL, ${payload})`);
    const answer = await runQuery(
      {
        db,
        registry: { [multiplayerSessionQuery.name]: multiplayerSessionQuery },
        auth: envFor('alice'),
        nextCheckpoint: () => 'cp',
      },
      { name: multiplayerSessionQuery.name, params: {} }
    );
    if (!('tables' in answer)) throw new Error(answer.status);
    const ids = (answer.tables['chess_multiplayer_games'] ?? []).map((row) =>
      String(row['id'])
    );
    expect(ids.sort()).toEqual(['legacy-1', 'mh-online']);
  } finally {
    await db.disconnect();
  }
});

test('single-player erasure clears erased seat only', async () => {
  const db = await openConformanceDb([...MATCH_HISTORY_TABLES]);
  try {
    const meta = packMatchHistoryMeta({
      codecVersion: 1,
      gameKind: 'quoridor-four',
      timeControlId: 0,
      outcome: 'red',
      reasonCode: reasonCodeOf('completed'),
      flags: META_FLAG.hasExtraSeats | winnersFlagMask(['red']),
    });
    const payload = encodeGenericHistoryPayload({
      v: 1,
      g: 'quoridor-four',
      m: ['e2e3'],
    });
    await db.run(sql`INSERT INTO match_history
      (id, created_at, updated_at, white_id, black_id, meta, ratings, payload)
      VALUES ('m-4p', ${NOW_ISO}, ${NOW_ISO}, 'alice', 'bob', ${meta}, NULL, ${payload})`);
    await db.run(sql`INSERT INTO match_history_extra_seats
      (id, match_id, owner_id, seat, ended_at)
      VALUES ('m-4p:2', 'm-4p', 'carol', 2, ${NOW_ISO})`);
    const aliceEnv = envFor('alice');
    await eraseMatchHistory({
      tx: wrapMutationDb(db, aliceEnv).tx,
      env: aliceEnv,
    });
    const rows = await db.query(sql<Record<string, unknown>>`
      SELECT mh.*, es.owner_id AS red_id FROM match_history AS mh
      LEFT JOIN match_history_extra_seats AS es
        ON es.match_id = mh.id AND es.seat = 2`);
    expect(rows).toHaveLength(1);
    const row = rows[0] ?? {};
    expect(row['white_id']).toBeNull();
    expect(row['black_id']).toBe('bob');
    expect(row['red_id']).toBe('carol');
    const normalized = normalizeMatchHistoryRow(row);
    expect(normalized['white_label']).toBe(DELETED_ACCOUNT_LABEL);
    expect(normalized['black_label']).toBe('bob');
    const exported = exportMatchHistoryRecord(row);
    expect(exported?.white).toBe(DELETED_ACCOUNT_LABEL);
    expect(exported?.black).toBe('bob');
    expect(exported?.erasedSeats).toEqual(['white']);
    expect(gameKindCodeOf('quoridor-four')).toBeGreaterThan(0);
    expect(decodeMatchHistoryPayload(row)).toMatchObject({ kind: 'generic' });
  } finally {
    await db.disconnect();
  }
});
