import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';
import { partitionFanoutRowsByTopic } from '@platform/sync-engine-shared/partition-fanout-rows';
import { filterPublishableImages } from '@platform/sync-engine-shared/row-image-guard';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import { topicsFromWriteCapture } from '@platform/sync-engine-shared/topic-map';
import {
  MULTIPLAYER_FOREIGN_TOPICS,
  MULTIPLAYER_TOPIC_MAP,
} from '@product/match-projection-shared/topic-map';
import fc from 'fast-check';

const CTX: TopicMapCtx = {
  actorId: 'alice',
  accountId: 'alice',
  deviceId: 'device',
  isAnon: false,
};

const arbOwner = fc.constantFrom('alice', 'bob', 'carol', 'dave', '', null);
const arbRows = fc.array(
  fc.record({
    id: fc.constantFrom('same-row', 'other-row'),
    owner_id: arbOwner,
    white_id: arbOwner,
    black_id: arbOwner,
    red_id: arbOwner,
    blue_id: arbOwner,
  }),
  { maxLength: 8 }
);
const TABLES = [
  'chess_multiplayer_games',
  'chess_multiplayer_players',
  'chess_opponent_searches',
] as const;

function routingProperty(
  db: ReturnType<typeof SqlClientImplBunSqlite.openMemory>
) {
  return fc.asyncProperty(
    fc.constantFrom(...TABLES),
    arbRows,
    fc.boolean(),
    async (table, rows, online) => {
      const source = online ? db : undefined;
      const expected = new Set<string>();
      const perRow: (readonly string[])[] = [];
      for (const row of rows) {
        const topics = await MULTIPLAYER_TOPIC_MAP[table].topics(
          row,
          CTX,
          source
        );
        perRow.push(topics);
        for (const topic of topics) expected.add(topic);
      }
      const actual = await topicsFromWriteCapture({
        topicMap: MULTIPLAYER_TOPIC_MAP,
        capture: { tables: [table], ids: {}, images: { [table]: rows } },
        ctx: CTX,
        ...(source === undefined ? {} : { db: source }),
      });
      expect(actual).toEqual([...expected].sort());
      expect(actual).not.toContain('room:ended-room');
      expect(actual).not.toContain('room:deleted-room');
      const partition = await partitionFanoutRowsByTopic({
        topicMap: MULTIPLAYER_TOPIC_MAP,
        rows: { [table]: rows },
        ctx: CTX,
        ...(source === undefined ? {} : { db: source }),
      });
      expect([...partition.keys()].sort()).toEqual([...expected].sort());
      for (const topic of expected)
        expect(partition.get(topic)).toEqual({
          [table]: rows.filter((_row, index) =>
            present(perRow[index], 'perRow[index]').includes(topic)
          ),
        });
    }
  );
}

test('batched multiplayer routing preserves every row destination and filters closed spaces', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.run(sql`CREATE TABLE spaces (
      id TEXT PRIMARY KEY, host_member_id TEXT, stopped_at TEXT, ended_at TEXT, deleted_at TEXT)`);
    await db.run(sql`INSERT INTO spaces (id, host_member_id, ended_at, deleted_at) VALUES
      ('alice-room', 'alice', NULL, NULL),
      ('bob-room', 'bob', NULL, NULL),
      ('carol-room', 'carol', NULL, NULL),
      ('dave-room', 'dave', NULL, NULL),
      ('ended-room', 'bob', '2026-10-01', NULL),
      ('deleted-room', 'carol', NULL, '2026-10-01')`);
    await db.run(sql`CREATE TABLE chess_multiplayer_players (
      id TEXT PRIMARY KEY, owner_id TEXT, game_id TEXT, deleted_at TEXT)`);
    await db.run(sql`INSERT INTO chess_multiplayer_players VALUES
      ('p1', 'bob', 'same-row', NULL),
      ('p2', 'carol', 'other-row', NULL),
      ('p3', 'dave', 'same-row', '2026-10-01')`);
    const missingPlayers = {
      id: 'same-row',
      owner_id: 'alice',
      white_id: null,
      black_id: '',
      red_id: null,
      blue_id: null,
    };
    await assertProperty(
      'multiplayer batch routing equals the complete per-row topic union',
      routingProperty(db),
      {
        examples: [
          ['chess_multiplayer_games', [missingPlayers], true],
          [
            'chess_multiplayer_games',
            [
              missingPlayers,
              { ...missingPlayers, white_id: 'alice' },
              { ...missingPlayers, id: 'other-row' },
            ],
            true,
          ],
        ],
      }
    );
  } finally {
    await db.disconnect();
  }
});

test('hosted-space routing reads fresh ownership and closure state on every call', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.run(sql`CREATE TABLE spaces (
      id TEXT PRIMARY KEY, host_member_id TEXT, stopped_at TEXT, ended_at TEXT, deleted_at TEXT)`);
    await db.run(
      sql`INSERT INTO spaces (id, host_member_id, ended_at, deleted_at) VALUES ('room', 'alice', NULL, NULL)`
    );
    const rows = {
      chess_multiplayer_players: [
        { id: 'same', owner_id: 'alice' },
        { id: 'same', owner_id: 'bob', deleted_at: '2026-10-24' },
      ],
    };
    const before = await partitionFanoutRowsByTopic({
      topicMap: MULTIPLAYER_TOPIC_MAP,
      rows,
      ctx: CTX,
      db,
    });
    expect(before.get('room:room')).toEqual({
      chess_multiplayer_players: [
        present(
          rows.chess_multiplayer_players[0],
          'rows.chess_multiplayer_players[0]'
        ),
      ],
    });
    await db.run(
      sql`UPDATE spaces SET host_member_id = 'bob' WHERE id = 'room'`
    );
    const moved = await partitionFanoutRowsByTopic({
      topicMap: MULTIPLAYER_TOPIC_MAP,
      rows,
      ctx: CTX,
      db,
    });
    expect(moved.get('room:room')).toEqual({
      chess_multiplayer_players: [
        present(
          rows.chess_multiplayer_players[1],
          'rows.chess_multiplayer_players[1]'
        ),
      ],
    });
    await db.run(
      sql`UPDATE spaces SET ended_at = '2026-10-24' WHERE id = 'room'`
    );
    const ended = await partitionFanoutRowsByTopic({
      topicMap: MULTIPLAYER_TOPIC_MAP,
      rows,
      ctx: CTX,
      db,
    });
    expect(ended.has('room:room')).toBe(false);
  } finally {
    await db.disconnect();
  }
});

test('profile updates fan out to active multiplayer opponents', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.run(sql`CREATE TABLE chess_multiplayer_players (
      id TEXT PRIMARY KEY, owner_id TEXT, game_id TEXT, deleted_at TEXT)`);
    await db.run(sql`CREATE TABLE chess_multiplayer_games (
      id TEXT PRIMARY KEY, white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT, deleted_at TEXT)`);
    await db.run(sql`INSERT INTO chess_multiplayer_games VALUES
      ('g1', 'alice', 'bob', NULL, NULL, NULL),
      ('g2', 'alice', 'carol', NULL, NULL, '2026-10-01')`);
    await db.run(sql`INSERT INTO chess_multiplayer_players VALUES
      ('p1', 'alice', 'g1', NULL),
      ('p2', 'bob', 'g1', NULL),
      ('p3', 'carol', 'g2', NULL)`);

    const topics = await MULTIPLAYER_FOREIGN_TOPICS.profile.topics(
      { id: 'alice', username: 'calm_rook' },
      CTX,
      db
    );
    expect(topics).toEqual(['user:bob']);
  } finally {
    await db.disconnect();
  }
});

test('a match reaches behind bookmarks only once a player was erased from it', () => {
  const { reachesBehindBookmarks } =
    MULTIPLAYER_TOPIC_MAP.chess_multiplayer_games;
  const match = { id: 'g1', white_id: 'alice', black_id: 'bob' };
  expect(reachesBehindBookmarks({ ...match, outcome: 'draw' })).toBe(false);
  for (const seat of ['white_id', 'black_id', 'red_id', 'blue_id'])
    expect(reachesBehindBookmarks({ ...match, [seat]: 'deleted:g1:x' })).toBe(
      true
    );
});

test('a deleted account is made known to everybody who ever played it', async () => {
  const db = SqlClientImplBunSqlite.openMemory();
  try {
    await db.run(sql`CREATE TABLE chess_multiplayer_players (
      id TEXT PRIMARY KEY, owner_id TEXT, game_id TEXT, deleted_at TEXT)`);
    await db.run(sql`CREATE TABLE chess_multiplayer_games (
      id TEXT PRIMARY KEY, white_id TEXT, black_id TEXT, red_id TEXT, blue_id TEXT, updated_at TEXT, deleted_at TEXT)`);
    await db.run(sql`INSERT INTO chess_multiplayer_players VALUES
      ('p1', 'alice', 'g1', '2026-10-20T12:00:00.000Z')`);
    await db.run(sql`INSERT INTO chess_multiplayer_games VALUES
      ('g1', 'alice', 'bob', NULL, NULL, '2026-10-20T12:00:00.000Z', NULL),
      ('g2', 'carol', 'dave', 'alice', NULL, '2026-10-13T12:00:01.000Z', NULL),
      ('g3', 'alice', 'erin', NULL, NULL, '2026-10-11T12:00:00.000Z', NULL),
      ('g4', 'bob', 'frank', NULL, NULL, '2026-10-20T12:00:00.000Z', NULL)`);
    const topicsFor = (deleted_at: string | null) =>
      MULTIPLAYER_FOREIGN_TOPICS.profile.topics(
        { id: 'alice', deleted_at },
        CTX,
        db
      );
    expect(await topicsFor(null)).toEqual([]);
    expect([...(await topicsFor('2026-10-20T12:00:00.000Z'))].sort()).toEqual([
      'user:bob',
      'user:carol',
      'user:dave',
      'user:erin',
    ]);
  } finally {
    await db.disconnect();
  }
});

test.each([
  'chess_multiplayer_reports',
  'chess_multiplayer_thinking_times',
  'chess_multiplayer_commands',
])(
  'no device hears about a row of %s, not even of the person in it',
  async (table) => {
    const rows = [
      { id: 'one', owner_id: 'alice', reporter_id: 'alice', subject_id: 'bob' },
    ];
    const routed = { topicMap: MULTIPLAYER_TOPIC_MAP, ctx: CTX };
    const capture = { tables: [table], ids: {}, images: { [table]: rows } };
    expect(await topicsFromWriteCapture({ ...routed, capture })).toEqual([]);
    const entries: TopicMap = MULTIPLAYER_TOPIC_MAP;
    expect(entries[table]?.rowImage?.publish?.({ id: 'one' }, CTX)).toBe(false);
  }
);

test('chess_multiplayer_games never publishes raw archived rows, and projects ongoing rows with match_id', async () => {
  // Archived settled rows without a companion match_history row have cleared
  // fen/pgn/reason and must be refused so clients refetch the decoded row
  // (preventing #5867/#5868).
  const settled = {
    id: 'match-1',
    white_id: 'alice',
    black_id: 'bob',
    match_id: null,
    fen: '',
    pgn: '',
    outcome: 'black',
    deleted_at: null,
  };
  expect(
    filterPublishableImages(
      { chess_multiplayer_games: [settled] },
      MULTIPLAYER_TOPIC_MAP,
      CTX
    )
  ).toEqual({});
  // Ongoing rows with null match_id are projected to match_id = id to match
  // chessMultiplayerSession's COALESCE(g.match_id, g.id).
  const ongoing = {
    id: 'match-2',
    white_id: 'alice',
    black_id: 'bob',
    match_id: null,
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    pgn: '',
    outcome: 'ongoing',
    deleted_at: null,
  };
  expect(
    filterPublishableImages(
      { chess_multiplayer_games: [ongoing] },
      MULTIPLAYER_TOPIC_MAP,
      CTX
    )
  ).toEqual({
    chess_multiplayer_games: [{ ...ongoing, match_id: 'match-2' }],
  });
  // Topics are still announced for settled rows so clients refetch instead of
  // keeping a stale or raw row.
  expect(
    await topicsFromWriteCapture({
      topicMap: MULTIPLAYER_TOPIC_MAP,
      capture: {
        tables: ['chess_multiplayer_games'],
        ids: {},
        images: { chess_multiplayer_games: [settled] },
      },
      ctx: CTX,
    })
  ).toContain('user:alice');
});

test('chess_multiplayer_device_control invalidates only owner user topic and never publishes raw row images', async () => {
  const entry = MULTIPLAYER_TOPIC_MAP.chess_multiplayer_device_control;
  expect(await entry.topics({ owner_id: 'bob', token: 'secret' }, CTX)).toEqual(
    ['user:bob']
  );
  expect(await entry.topics({}, CTX)).toEqual(['user:alice']);
  const entries: TopicMap = MULTIPLAYER_TOPIC_MAP;
  expect(
    entries['chess_multiplayer_device_control']?.rowImage?.publish?.(
      { owner_id: 'bob', token: 'secret' },
      CTX
    )
  ).toBe(false);
});
