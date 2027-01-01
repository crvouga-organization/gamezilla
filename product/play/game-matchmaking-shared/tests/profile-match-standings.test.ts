import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import { Sql } from '@platform/sql-shared/sql';
import {
  acceptDraw,
  offerDraw,
} from '@product/game-matchmaking-shared/game-decisions';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import {
  boardOf,
  type FinishedMatch,
  finishedMatchOf,
  gameBoardsOf,
  headToHeadTotal,
  matchGameIdOf,
  matchResultFor,
  matchSpeedOf,
  withGameBetween,
} from '@product/game-matchmaking-shared/profile-match-standings';
import { archiveMultiplayerGame } from '@product/match-history-shared/match-history-archive';
import {
  decodeSessionGameRows,
  ownGamesSql,
} from '@product/match-history-shared/match-history-query-sql';
import { openConformanceDb } from '@product/permissions-shared/world';
import fc from 'fast-check';
import { MULTISEAT_GAMES, multiseatGame } from './multiseat-fixture';

const game = (
  white: string,
  black: string,
  outcome: string,
  extra: Record<string, unknown> = {}
) =>
  finishedMatchOf({
    white_id: white,
    black_id: black,
    outcome,
    fen: 'f',
    time_control: null,
    ...extra,
  });

test('tied wins share a rank, the next distinct score skips ahead, and ties order by id', () => {
  const board = boardOf([
    game('me', 'ann', 'white'),
    game('me', 'bob', 'white'),
    game('cat', 'me', 'white'),
  ]);
  expect(board.entries.map((e) => [e.person, e.wins, e.rank])).toEqual([
    ['me', 2, 1],
    ['cat', 1, 2],
    ['ann', 0, 3],
    ['bob', 0, 3],
  ]);
  expect(board.total).toBe(4);
});

test('deleted accounts never rank and a draw credits nobody', () => {
  const board = boardOf([
    game('me', 'deleted:x', 'black'),
    game('me', 'ann', 'draw'),
  ]);
  expect(board.entries.map((e) => e.person)).toEqual(['ann', 'me']);
  expect(board.entries.every((e) => e.wins === 0)).toBe(true);
});

test('a per-game board appears only once two games have been played', () => {
  const matches = [game('me', 'a', 'white'), game('me', 'b', 'white')];
  expect(gameBoardsOf(matches, () => 'game-a')).toEqual([]);
  const ids = ['game-a', 'game-b'];
  let turn = 0;
  const split = gameBoardsOf(matches, () => ids[turn++] ?? null);
  expect(split.map((g) => g.id)).toEqual(['game-a', 'game-b']);
});

test('only offered clocks contribute speed choices, grouped by rating speed in display order', () => {
  const gameOf = matchGameIdOf(MULTISEAT_GAMES);
  const speedOf = matchSpeedOf(MULTISEAT_GAMES);
  const row = (control: string) =>
    game('me', 'friend', 'red', {
      red_id: 'rival',
      blue_id: 'peer',
      fen: 'four-seat-reference:2',
      time_control: control,
    });
  const matches = ['3+0', '5+3', 'play', 'not-a-clock'].map((control) =>
    row('four-seat-reference/' + control)
  );
  matches.push(row('other/10+5'));
  expect(gameBoardsOf(matches, gameOf, 'me', { speedOf })).toEqual([]);
  matches.push(row('four-seat-reference/3d'), row('four-seat-reference/1+0'));
  expect(gameBoardsOf(matches, gameOf, 'me', { speedOf })).toMatchObject([
    {
      id: 'four-seat-reference',
      total: 4,
      speeds: ['bullet', 'blitz', 'daily'],
    },
  ]);
});

test('a viewer sees won, lost or draw from the seat their id holds', () => {
  const match = game('me', 'you', 'black');
  expect(matchResultFor(match, 'me')).toBe('lost');
  expect(matchResultFor(match, 'you')).toBe('won');
  expect(matchResultFor(game('me', 'you', 'draw'), 'me')).toBe('draw');
});

test('rank is 1-based, non-decreasing down the board, and the board stays bounded', async () => {
  await assertProperty(
    'standing ranks',
    fc.property(
      fc.array(
        fc.record({
          white: fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'),
          black: fc.constantFrom('g', 'h', 'i', 'j', 'k', 'l'),
          outcome: fc.constantFrom('white', 'black', 'draw'),
        }),
        { maxLength: 40 }
      ),
      (rows) => {
        const board = boardOf(
          rows.map((r) => game(r.white, r.black, r.outcome))
        );
        const ranks = board.entries.map((e) => e.rank);
        expect(ranks[0] ?? 1).toBe(1);
        expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
        const wins = board.entries.map((e) => e.wins);
        expect(wins).toEqual([...wins].sort((x, y) => y - x));
        expect(board.total).toBeLessThanOrEqual(12);
      }
    )
  );
});

test('preserve the owner rank beyond the leaders without dropping any game filters', () => {
  const matches = Array.from({ length: 30 }, (_, i) =>
    game('me', 'opponent' + i, 'black')
  );
  const board = boardOf(matches, 'me');
  expect(board.entries).toHaveLength(25);
  expect(board.outsideLeaders).toEqual({
    person: 'me',
    rank: 31,
    games: 30,
    wins: 0,
  });
  const boards = gameBoardsOf(matches, (row) => row.black_id, 'me');
  expect(boards.length).toBeGreaterThanOrEqual(13);
  expect(boards[0]?.outsideLeaders).toBeUndefined();
});

test('a tied owner past row 25 keeps their shared place only in the relevant game', () => {
  const matches = Array.from({ length: 26 }, (_, i) =>
    game('z-owner', 'player-' + i, 'draw', { fen: 'A' })
  );
  matches.push(game('z-owner', 'player-0', 'white', { fen: 'B' }));
  const [a, b] = gameBoardsOf(matches, (row) => row.fen, 'z-owner');
  expect(a?.entries).toHaveLength(25);
  expect(a?.outsideLeaders).toEqual({
    person: 'z-owner',
    rank: 1,
    wins: 0,
    games: 26,
  });
  expect(a?.total).toBe(27);
  expect(b?.outsideLeaders).toBeUndefined();
  expect(b?.entries[0]).toEqual({
    person: 'z-owner',
    rank: 1,
    wins: 1,
    games: 1,
  });
  expect(boardOf(matches, 'z-owner').outsideLeaders).toBeUndefined();
});

const TABLE = { red_id: 'cat', blue_id: 'dan' };

function sharedBy(winners: string) {
  return game('me', 'ann', 'draw', { ...TABLE, winners });
}

test('everybody who shares a victory counts a win and nobody else at the table does', () => {
  const shared = sharedBy('white,red');
  expect(
    ['me', 'ann', 'cat', 'dan', 'visitor'].map((viewer) =>
      matchResultFor(shared, viewer)
    )
  ).toEqual(['won', 'lost', 'won', 'lost', 'lost']);
  expect(boardOf([shared, sharedBy('black,red,blue')]).entries).toEqual([
    { person: 'cat', wins: 2, games: 2, rank: 1 },
    { person: 'ann', wins: 1, games: 2, rank: 2 },
    { person: 'dan', wins: 1, games: 2, rank: 2 },
    { person: 'me', wins: 1, games: 2, rank: 2 },
  ]);
});

const SEATED = [
  { person: 'me', side: 'white' },
  { person: 'ann', side: 'black' },
  { person: 'cat', side: 'red' },
  { person: 'dan', side: 'blue' },
];

type Seated = (typeof SEATED)[number];

function endedBy(winners: readonly Seated[]) {
  const sides = winners.map(({ side }) => side).join(',');
  if (winners.length === 1) return game('me', 'ann', sides, TABLE);
  return winners.length === SEATED.length
    ? game('me', 'ann', 'draw', TABLE)
    : sharedBy(sides);
}

function victoriesOf(seat: Seated, endings: readonly Seated[][]): number {
  return endings.filter(
    (winners) => winners.length < SEATED.length && winners.includes(seat)
  ).length;
}

test('the wins on a board are the times a person was named without the whole table', async () => {
  await assertProperty(
    'shared victories on a board',
    fc.property(
      fc.array(fc.subarray(SEATED, { minLength: 1 }), { maxLength: 30 }),
      (endings) => {
        const { entries } = boardOf(endings.map(endedBy));
        const wins = new Map(
          entries.map((entry) => [entry.person, entry.wins])
        );
        for (const seat of SEATED)
          expect(wins.get(seat.person) ?? 0).toBe(victoriesOf(seat, endings));
      }
    )
  );
});

const NOTHING_PLAYED = { played: 0, won: 0, lost: 0, drawn: 0 };

function between(
  matches: readonly FinishedMatch[],
  one: string,
  other: string
) {
  return matches.reduce(
    (score, match) => withGameBetween(score, match, one, other),
    NOTHING_PLAYED
  );
}

test('an archived draw by agreement counts as a loss for the player who left', async () => {
  const game = multiseatGame({ revision: 4, stand_ins: 'black' });
  const offered = offerDraw(game, 'alice');
  const agreed = acceptDraw(acceptDraw(offered, 'carol'), 'dave');
  expect(agreed).toMatchObject({ outcome: 'draw', reason: 'agreement' });
  const db = await openConformanceDb(MULTIPLAYER_TABLES);
  try {
    await archiveMultiplayerGame(db, agreed, { stakes: 'rated', nowMs: 1_000 });
    const games = Sql.retype<Record<string, unknown>>(ownGamesSql('bob'));
    const [row] = decodeSessionGameRows(await db.query(games));
    if (!row) throw new Error('Missing archived match');
    const match = finishedMatchOf(row);
    expect(
      ['alice', 'bob', 'carol', 'dave'].map((id) => matchResultFor(match, id))
    ).toEqual(['draw', 'lost', 'draw', 'draw']);
    expect(between([match], 'bob', 'alice')).toEqual({
      ...NOTHING_PLAYED,
      played: 1,
      lost: 1,
    });
  } finally {
    await db.disconnect();
  }
});

test('a game between two people counts for whoever did better in it', () => {
  const counted = [
    [game('me', 'ann', 'white'), { won: 1, lost: 0, drawn: 0 }],
    [game('ann', 'me', 'white'), { won: 0, lost: 1, drawn: 0 }],
    [sharedBy('white,red'), { won: 1, lost: 0, drawn: 0 }],
    [game('me', 'ann', 'draw'), { won: 0, lost: 0, drawn: 1 }],
    [sharedBy('white,black'), { won: 0, lost: 0, drawn: 1 }],
    [game('me', 'ann', 'red', TABLE), { won: 0, lost: 0, drawn: 0 }],
    [game('me', 'ann', 'unscored'), { won: 0, lost: 0, drawn: 0 }],
  ] as const;
  for (const [match, score] of counted)
    expect(between([match], 'me', 'ann')).toEqual({ played: 1, ...score });
});

test('two people read one record from both sides, however it is split over games', async () => {
  await assertProperty(
    'the record between two people',
    fc.property(
      fc.array(fc.subarray(SEATED, { minLength: 1 }), { maxLength: 30 }),
      fc.nat({ max: 30 }),
      (endings, cut) => {
        const matches = endings.map(endedBy);
        const mine = between(matches, 'me', 'ann');
        expect(mine.played).toBe(matches.length);
        expect(between(matches, 'ann', 'me')).toEqual({
          ...mine,
          won: mine.lost,
          lost: mine.won,
        });
        expect(
          headToHeadTotal([
            between(matches.slice(0, cut), 'me', 'ann'),
            between(matches.slice(cut), 'me', 'ann'),
          ])
        ).toEqual(mine);
      }
    )
  );
});
