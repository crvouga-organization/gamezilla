import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk } from '@platform/sql-shared/sql';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import { NEW_MULTIPLAYER_RATING } from '@product/game-matchmaking-shared/multiplayer-rating';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { MultiplayerRatingRepository } from '@product/game-matchmaking-shared/rating-repository';
import { openConformanceDb } from '@product/permissions-shared/world';
import fc from 'fast-check';

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;
const roster = fc
  .constantFrom(2, 4)
  .chain((size) =>
    fc.shuffledSubarray([...PEOPLE], { minLength: size, maxLength: size })
  );
const TODAY = '2026-12-29T00:00:00.000Z';
const NOON = '2026-12-29T12:00:00.000Z';
const history = fc.array(
  fc.record({
    people: roster,
    outcome: fc.constantFrom(
      'ongoing',
      'white',
      'black',
      'red',
      'blue',
      'draw',
      'aborted'
    ),
    deleted: fc.boolean(),
    began: fc.constantFrom('2026-12-28T23:59:59.999Z', TODAY, NOON),
  }),
  { maxLength: 12 }
);

type HistoryRow = {
  readonly people: readonly string[];
  readonly outcome: string;
  readonly deleted: boolean;
  readonly began: string;
};

async function seedHistory(db: SqlClient, rows: readonly HistoryRow[]) {
  if (rows.length > 0)
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, red_id, blue_id, outcome, deleted_at, created_at)
      VALUES ${bulk(
        rows.map((row, index) => [
          `history-${index}`,
          row.people[0],
          row.people[1],
          row.people[2] ?? null,
          row.people[3] ?? null,
          row.outcome,
          row.deleted ? 'deleted-fixture' : null,
          row.began,
        ])
      )}`);
}

async function assertHistory(db: SqlClient, rows: readonly HistoryRow[]) {
  await seedHistory(db, rows);
  const games = new MultiplayerGameRepository(db);
  const owners = ['dave', 'bob', 'nobody', 'alice', 'carol', 'dave'];
  const grouped = await games.matchmakingFacts(owners);
  expect(grouped.size).toBe(5);
  for (const size of [2, 3, 4]) {
    const players = ['dave', 'bob', 'alice', 'carol'].slice(0, size);
    const seated = await games.matchmakingFacts(players);
    expect(seated.size).toBe(size);
    for (const id of players) expect(seated.get(id)).toEqual(grouped.get(id));
  }
  for (const owner of owners) {
    const finished = rows.filter(
      (row) => !row.deleted && !['ongoing', 'aborted'].includes(row.outcome)
    );
    const begun = rows.filter(
      (row) =>
        !row.deleted && row.outcome !== 'aborted' && row.people.includes(owner)
    );
    const today = Date.parse(TODAY);
    const limits = await games.searchLimits(owner, today);
    expect(limits.unfinished).toBe(await games.unfinishedCount(owner));
    expect(limits.startedAt.map(String).sort()).toEqual(
      begun
        .filter((row) => row.outcome === 'ongoing' || row.began >= TODAY)
        .map((row) => row.began)
        .sort()
    );
    expect((await games.begunAt(owner, today)).map(String).sort()).toEqual(
      begun
        .filter((row) => row.began >= TODAY)
        .map((row) => row.began)
        .sort()
    );
    expect(grouped.get(owner)).toEqual({
      unfinished: await games.unfinishedCount(owner),
      colourBalance: finished.reduce(
        (balance, row) =>
          balance +
          (row.people[0] === owner ? 1 : row.people[1] === owner ? -1 : 0),
        0
      ),
    });
  }
  expect(await games.matchmakingFacts([])).toEqual(new Map());
}

async function checkHistory(db: SqlClient, rows: readonly HistoryRow[]) {
  const discard = new Error('Discard generated formation history');
  try {
    await db.transaction(async (tx) => {
      await assertHistory(tx, rows);
      throw discard;
    });
  } catch (error) {
    if (error !== discard) throw error;
  }
}

test('batched formation facts preserve eligibility and colour balance for two- and four-seat histories', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await assertProperty(
      'formation roster facts equal accepted history',
      fc.asyncProperty(history, (rows) => checkHistory(db, rows))
    );
  } finally {
    await db.disconnect();
  }
});

test('consecutive formation examples leave no retained fixture history', async () => {
  // regression: formation-property-retains-history
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await checkHistory(db, [
      {
        people: ['alice', 'bob'],
        outcome: 'ongoing',
        deleted: false,
        began: NOON,
      },
      {
        people: ['dave', 'carol', 'alice', 'bob'],
        outcome: 'draw',
        deleted: false,
        began: TODAY,
      },
    ]);
    await checkHistory(db, []);
    expect(
      await db.query(
        sql<{ id: string }>`SELECT id FROM chess_multiplayer_games`
      )
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('batched starting ratings preserve owner identity, speed, null defaults and absent people', async () => {
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_ratings
      (id, owner_id, speed, rating, rating_deviation, volatility_micros, games, deleted_at)
      VALUES ('dave-blitz', 'dave', 'blitz', 1670, 90, 55000, 20, NULL),
        ('alice-blitz', 'alice', 'blitz', 1822, NULL, NULL, 12, NULL),
        ('carol-deleted', 'carol', 'blitz', 2500, 80, 55000, 20, 'deleted-fixture'),
        ('dave-daily', 'dave', 'daily', 2100, 80, 55000, 20, NULL)`);
    const ratings = new MultiplayerRatingRepository(db);
    const people = ['bob', 'alice', 'dave', 'carol', 'bob'];
    const batch = await ratings.readMany(people, 'blitz');
    for (const person of people)
      expect(batch.get(person)).toEqual(await ratings.read(person, 'blitz'));
    expect(batch.get('dave')?.rating).toBe(1670);
    expect(batch.get('alice')?.rating).toBe(1822);
    expect(batch.get('bob')).toEqual(NEW_MULTIPLAYER_RATING);
    expect(batch.get('carol')).toEqual(NEW_MULTIPLAYER_RATING);
    expect(await ratings.readMany([], 'blitz')).toEqual(new Map());
  } finally {
    await db.disconnect();
  }
});
