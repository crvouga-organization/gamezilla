import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import sql from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  decodeArchivedPgnFromRow,
  hydrateArchivedGameRowsAsync,
} from '@product/match-history-shared/match-history-archive';
import {
  base64UrlDecode,
  base64UrlEncode,
  decodeGenericHistoryPayload,
  decodeMatchHistoryPayload,
  encodeGenericHistoryPayload,
} from '@product/match-history-shared/match-history-codec';
import {
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import { exportMatchHistoryRecord } from '@product/match-history-shared/match-history-export';
import {
  DELETED_ACCOUNT_LABEL,
  MATCH_HISTORY_META,
  MATCH_HISTORY_RATINGS,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from '@product/match-history-shared/match-history-meta';
import { decodeSessionGameRows } from '@product/match-history-shared/match-history-query-sql';
import {
  eraseMatchHistory,
  normalizeMatchHistoryRow,
} from '@product/match-history-shared/match-history-sql';
import {
  MATCH_HISTORY_DOMAIN,
  MATCH_HISTORY_TOPIC_MAP,
} from '@product/match-history-shared/match-history-tables';
import { openConformanceDb } from '@product/permissions-shared/world';

const MATCH_HISTORY_TEST_TABLES = [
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
    domain: MATCH_HISTORY_DOMAIN,
    name: 'match_history_spaces',
    columns: {
      match_id: 'text',
      space_id: 'text',
      ended_at: 'timestamp',
    },
    uniqueIndexes: ['match_id'],
    indexes: [['space_id', 'ended_at']],
  }),
] as const;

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
    META_FLAGS.winnersMask(['white', 'red']) |
    META_FLAGS.standInsMask(['blue']);
  const packed = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: META_CODES.timeControl('5+3'),
    outcome: 'draw',
    reasonCode: META_CODES.reason('agreement'),
    flags,
  });
  expect(Number.isSafeInteger(packed)).toBe(true);
  expect(packed).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  expect(MATCH_HISTORY_META.unpack(String(packed))).toEqual({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: META_CODES.timeControl('5+3'),
    outcome: 'draw',
    reasonCode: META_CODES.reason('agreement'),
    flags,
  });
  expect(META_CODES.timeControlLabel(META_CODES.timeControl('10+17'))).toBe(
    '10+17'
  );
  expect(META_CODES.timeControlLabel(META_CODES.timeControl('3d'))).toBe('3d');
  expect(META_CODES.timeControlLabel(META_CODES.timeControl(null))).toBeNull();
});

test('ratings bit-pack round-trips signed deltas and null casual games', () => {
  const packed = MATCH_HISTORY_RATINGS.pack({
    whiteBefore: 1520,
    whiteDiff: -18,
    blackBefore: 1495,
    blackDiff: 18,
  });
  expect(packed).not.toBeNull();
  expect(Number.isSafeInteger(packed)).toBe(true);
  expect(MATCH_HISTORY_RATINGS.unpack(String(packed))).toEqual({
    whiteBefore: 1520,
    whiteDiff: -18,
    blackBefore: 1495,
    blackDiff: 18,
  });
  expect(MATCH_HISTORY_RATINGS.pack(null)).toBeNull();
  expect(MATCH_HISTORY_RATINGS.unpack(null)).toBeNull();
});

test('compact history shows rating changes only for a known rated online game', () => {
  const ratings = MATCH_HISTORY_RATINGS.pack({
    whiteBefore: 1520,
    whiteDiff: -18,
    blackBefore: 1495,
    blackDiff: 18,
  });
  for (const [codecVersion, flags, stakes] of [
    [1, META_FLAG.rated | META_FLAG.clocksRounded, 'rated'],
    [1, 0, 'casual'],
    [1, META_FLAG.friendSpace | META_FLAG.rated, 'casual'],
    [2, META_FLAG.rated, 'casual'],
  ] as const) {
    const meta = MATCH_HISTORY_META.pack({
      codecVersion,
      gameKind: 'chess',
      timeControlId: META_CODES.timeControl('5+0'),
      outcome: 'black',
      reasonCode: META_CODES.reason('resign'),
      flags,
    });
    expect(normalizeMatchHistoryRow({ meta, ratings })).toMatchObject({
      stakes,
      white_rating_diff: stakes === 'rated' ? -18 : null,
      black_rating_diff: stakes === 'rated' ? 18 : null,
    });
  }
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
      r: { white_id: 1 },
    })
  ).toThrow();
  expect(decodeGenericHistoryPayload('{"v":9,"g":"x","m":[]}')).toMatchObject({
    kind: 'error',
    code: 'unsupported-version',
  });
});

test('compact payloads reject embedded people and a binary codec for the wrong game', () => {
  expect(
    decodeGenericHistoryPayload(
      '{"v":1,"g":"quoridor","m":[],"r":{"creator":"player"}}'
    )
  ).toMatchObject({ kind: 'error', code: 'invalid-envelope' });
  const meta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'connect-four',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: META_FLAG.chessBinary,
  });
  expect(
    decodeMatchHistoryPayload({ meta, payload: 'AQIHJ2OEEBHQjnW6YJE' })
  ).toMatchObject({ kind: 'error', code: 'game-mismatch' });
});

test('topic map detects erased meta bits', () => {
  const erasedMeta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: META_FLAGS.erasedFlag('white'),
  });
  const liveMeta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: 0,
  });
  const seats = { white_id: 'alice', black_id: 'bob' };
  const topics = MATCH_HISTORY_TOPIC_MAP.match_history.topics;
  expect(topics({ ...seats, meta: String(liveMeta) })).toEqual([
    'user:alice',
    'user:bob',
  ]);
  const friendMeta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: META_FLAG.friendSpace,
  });
  expect(topics({ ...seats, meta: String(friendMeta) })).toEqual([]);
  expect(topics({ black_id: 'bob', meta: String(erasedMeta) })).toEqual([
    'user:bob',
  ]);
  expect(MATCH_HISTORY_META.hasErasedSeat(String(erasedMeta))).toBe(true);
  expect(MATCH_HISTORY_META.hasErasedSeat(String(liveMeta))).toBe(false);
  expect(
    MATCH_HISTORY_TOPIC_MAP.match_history.reachesBehindBookmarks({
      meta: String(erasedMeta),
    })
  ).toBe(true);
});

test('single-player erasure clears erased seat only', async () => {
  const db = await openConformanceDb([...MATCH_HISTORY_TEST_TABLES]);
  try {
    const meta = MATCH_HISTORY_META.pack({
      codecVersion: 1,
      gameKind: 'quoridor-four',
      timeControlId: 0,
      outcome: 'red',
      reasonCode: META_CODES.reason('completed'),
      flags: META_FLAG.hasExtraSeats | META_FLAGS.winnersMask(['red']),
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
    expect(META_CODES.gameKind('quoridor-four')).toBeGreaterThan(0);
    expect(decodeMatchHistoryPayload(row)).toMatchObject({ kind: 'generic' });
  } finally {
    await db.disconnect();
  }
});

test('a damaged or future replay never discards neighboring games or exposes raw storage', () => {
  const meta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'connect-four',
    timeControlId: 0,
    outcome: 'black',
    reasonCode: 0,
    flags: META_FLAG.rated,
  });
  const supported = {
    id: 'before',
    mh_m: meta,
    mh_p: '{"v":1,"g":"connect-four","m":["4"],"s":"c4:1"}',
  };
  const legacy = {
    id: 'legacy',
    fen: 'legacy-position',
    mh_m: null,
    mh_p: null,
  };
  const list = [
    supported,
    { ...supported, id: 'damaged', mh_m: 0, mh_p: 'unreadable' },
    { ...supported, id: 'future', mh_m: meta + 1 },
    { ...supported, id: 'invalid-version', mh_p: '{"v":{"toString":"bad"}}' },
    {
      ...supported,
      id: 'other-game',
      mh_p: '{"v":1,"g":"chess","m":[],"s":"wrong"}',
    },
    legacy,
    { ...supported, id: 'after' },
  ];
  const before = structuredClone(list);
  const decoded = decodeSessionGameRows(list);
  expect(decoded.map((row) => [row['id'], row['fen']])).toEqual([
    ['before', 'c4:1'],
    ['future', ''],
    ['invalid-version', ''],
    ['other-game', ''],
    ['legacy', 'legacy-position'],
    ['after', 'c4:1'],
  ]);
  expect(decoded[1]).toMatchObject({ stakes: 'casual', outcome: 'black' });
  expect(JSON.stringify(decoded)).not.toMatch(/unreadable|wrong|mh_p|toString/);
  expect(list).toEqual(before);
  const exported = exportMatchHistoryRecord({
    meta: meta + 1,
    payload: supported.mh_p,
    ratings: 1,
  });
  expect(exported).toMatchObject({ ratings: null, rated: false, moves: [] });
  expect(exported?.decodeError).toContain('unsupported-meta-version');
});

function genericArchive() {
  const genericMeta = MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'custom',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: META_CODES.reason('completed'),
    flags: 0,
  });
  const genericPayload = encodeGenericHistoryPayload({
    v: 1,
    g: 'custom',
    m: ['1. e4 e5 1-0'],
  });
  return { genericMeta, genericPayload };
}

test('hydrateArchivedGameRowsAsync decodes generic rows, skips codec when unused, and always strips mh_* columns', async () => {
  const { genericMeta, genericPayload } = genericArchive();
  let loads = 0;
  registerChessHistoryCodecLoader(async () => {
    loads += 1;
    throw new Error('codec must not load for generic or ongoing rows');
  });
  try {
    expect(
      decodeArchivedPgnFromRow({
        meta: genericMeta,
        payload: genericPayload,
        white_id: 'alice',
        black_id: 'bob',
      })
    ).toBe('1. e4 e5 1-0');
    const rows = await hydrateArchivedGameRowsAsync([
      {
        id: 'ongoing',
        outcome: 'ongoing',
        pgn: '',
        mh_m: genericMeta,
        mh_p: genericPayload,
        mh_w: 'alice',
        mh_b: 'bob',
      },
      {
        id: 'missing',
        outcome: 'white',
        pgn: '',
        mh_m: null,
        mh_p: null,
        mh_w: null,
        mh_b: null,
      },
      {
        id: 'generic',
        outcome: 'white',
        pgn: '',
        mh_m: genericMeta,
        mh_p: genericPayload,
        mh_w: 'alice',
        mh_b: 'bob',
      },
    ]);
    expect(loads).toBe(0);
    expect(rows.map((row) => [row['id'], row['pgn']])).toEqual([
      ['ongoing', ''],
      ['missing', ''],
      ['generic', '1. e4 e5 1-0'],
    ]);
    for (const row of rows) {
      for (const key of ['mh_m', 'mh_p', 'mh_w', 'mh_b']) {
        expect(key in row).toBe(false);
      }
    }
  } finally {
    resetRegisteredChessHistoryCodecForTests();
  }
});
