import { expect, test } from 'bun:test';
import {
  standings,
  tournamentResults,
  WEEK,
  weeklyResults,
  weekStart,
} from '@libs/game-session-client-ts/weekly-standings';
import {
  type GameSession,
  newGameSession,
} from '@libs/game-session-shared-ts/game-session-state';

const monday = Date.parse('2026-12-28T00:00:00Z');
const person = (id: string) => ({ kind: 'person' as const, person: id });
const gameId = (fen: string) =>
  fen === 'disabled' ? undefined : fen.split(':')[0];

function game(id: string, changes: Partial<GameSession> = {}): GameSession {
  return {
    ...newGameSession({ id, creator: 'alice', position: 'race:1' }),
    status: 'completed',
    startedAt: monday - 30000,
    endedAt: monday,
    black: person('bob'),
    outcome: 'white wins by resignation',
    ...changes,
  };
}

test('the final millisecond on Sunday and midnight on Monday belong to different UTC weeks', () => {
  expect(weekStart(monday - 1)).toBe(monday - WEEK);
  expect(weekStart(monday)).toBe(monday);
  expect(weekStart(Date.parse('2027-01-03T23:59:59.999Z'))).toBe(monday);
  expect(weekStart(Date.parse('2027-01-04T00:00:00Z'))).toBe(monday + WEEK);
  const results = weeklyResults(
    {
      current: game('new', { outcome: 'black wins on time' }),
      history: [game('old', { endedAt: monday - 1 })],
    },
    gameId
  );
  expect(results.get(monday - WEEK)?.get('alice')?.points).toBe(3);
  expect(results.get(monday)?.get('alice')?.points).toBe(0);
  expect(results.get(monday)?.get('bob')?.points).toBe(3);
});

test('only the earliest finish for the unordered roster and game counts, with stable ids breaking ties', () => {
  const first = game('a', { outcome: 'draw' });
  const second = game('b', { fen: 'race:2' });
  const rematch = game('later', {
    white: person('bob'),
    black: person('alice'),
    endedAt: monday + 10,
  });
  const differentGame = game('arena', { fen: 'arena:1', endedAt: monday + 20 });
  const differentOpponent = game('cat', {
    black: person('cat'),
    endedAt: monday + 30,
  });
  const history = [differentOpponent, rematch, second, first, differentGame];
  const table = weeklyResults({ current: first, history }, gameId).get(monday);
  expect(table?.get('alice')?.results.map((row) => row.game.id)).toEqual([
    'a',
    'arena',
    'cat',
  ]);
  expect(table?.get('alice')?.points).toBe(7);
  expect(table?.get('bob')?.points).toBe(1);
  expect(history.map((item) => item.id)).toEqual([
    'cat',
    'later',
    'b',
    'a',
    'arena',
  ]);
  expect(
    weeklyResults(
      { current: null, history: [...history].reverse() },
      gameId
    ).get(monday)
  ).toEqual(table);
});

test('shared winners tie at two points and losers share third, even after a four-seat rematch', () => {
  const match = game('joint', {
    sides: ['white', 'black', 'red', 'blue'],
    red: person('cat'),
    blue: person('dan'),
    outcome: 'white and red win by score',
  });
  const rematch = {
    ...match,
    id: 'again',
    endedAt: monday + 1,
    red: person('dan'),
    blue: person('cat'),
  };
  const rows = standings(
    weeklyResults({ current: rematch, history: [match] }, gameId).get(monday)
  );
  expect(rows.map((row) => [row.person, row.points, row.rank])).toEqual([
    ['alice', 2, 1],
    ['cat', 2, 1],
    ['bob', 0, 3],
    ['dan', 0, 3],
  ]);
  expect(rows.every((row) => row.results.length === 1)).toBe(true);
  expect(standings(undefined)).toEqual([]);
});

test('ineligible games neither score nor reserve a roster’s first finish', () => {
  const invalid: Partial<GameSession>[] = [
    { status: 'cancelled' },
    { status: 'active' },
    { status: 'configuring' },
    { mode: 'vs-bot' },
    { black: { kind: 'bot', person: '' } },
    { black: { kind: 'local', person: '' } },
    { black: { kind: 'invitation', person: 'bob' } },
    { standIns: ['white'] },
    { black: person('alice') },
    { white: person('') },
    { fen: 'disabled' },
    { startedAt: null },
    { startedAt: Number.NaN },
    { endedAt: null },
    { startedAt: monday + 1 },
    { endedAt: Infinity },
    { outcome: '' },
    { outcome: 'aborted' },
    { outcome: 'white wins by   ' },
    { outcome: 'red wins by score' },
  ];
  const history = invalid.map((over, index) => game(String(index), over));
  expect(weeklyResults({ current: null, history }, gameId).size).toBe(0);
  const valid = game('valid', { endedAt: monday + 1 });
  const week = weeklyResults({ current: valid, history }, gameId).get(monday);
  expect(week?.get('alice')?.results).toEqual([{ game: valid, points: 3 }]);
});

test.each([
  'white and red win by score',
  'white and white win by score',
  'white wins nonsense',
])('malformed outcome %s cannot displace the first valid result', (outcome) => {
  const current = game('later', { endedAt: monday + 10, outcome: 'draw' });
  const history = [game('invalid', { outcome })];
  expect(
    weeklyResults({ history, current }, gameId).get(monday)?.get('alice')
      ?.points
  ).toBe(1);
});

test('recomputing after retention uses only the remaining sessions', () => {
  const later = game('later', { endedAt: monday + 1, outcome: 'draw' });
  const history = [game('oldest'), later];
  expect(
    weeklyResults({ current: null, history }, gameId).get(monday)?.get('alice')
      ?.points
  ).toBe(3);
  expect(
    weeklyResults({ current: null, history: [later] }, gameId)
      .get(monday)
      ?.get('alice')?.points
  ).toBe(1);
});

test('a stand-in that has left the board and unknown older games never score', () => {
  const history = [
    game('sub', { hadStandIn: true }),
    game('old', { hadStandIn: undefined }),
  ];
  expect(weeklyResults({ current: null, history }, gameId).size).toBe(0);
});

test.each([
  'white wins because black stayed away',
  'white wins because the opponent stayed away',
])('counts an absence win: %s', (outcome) => {
  expect(
    weeklyResults({ current: game('won', { outcome }), history: [] }, gameId)
      .get(monday)
      ?.get('alice')?.points
  ).toBe(3);
});

test('a four-player withdrawal scores no draw and leaves that lineup eligible for a rematch', () => {
  const cancelled = game('withdrawal', {
    sides: ['white', 'black', 'red', 'blue'],
    red: person('cat'),
    blue: person('dan'),
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  const history = [cancelled];
  expect(weeklyResults({ current: null, history }, gameId).size).toBe(0);
  const current = {
    ...cancelled,
    id: 'rematch',
    endedAt: monday + 1000,
    outcome: 'red wins by score',
    outcomeReason: 'score',
  };
  const table = weeklyResults({ current, history }, gameId).get(monday);
  expect(table?.get('cat')?.points).toBe(3);
  expect(table?.get('alice')?.points).toBe(0);
});

const cup = {
  id: 'cup',
  game: 'race',
  players: ['alice', 'bob', 'cat'],
  seats: 2,
  createdAt: monday,
  first: 1,
  limit: null,
};

function cupGame(id: string, changes: Partial<GameSession> = {}) {
  return game(id, { tournamentId: cup.id, ...changes });
}

test('round robin respects the game boundary, rejects repeat pairs and does not re-score after closure', () => {
  const history = [
    cupGame('prior'),
    cupGame('wrong game', { fen: 'arena:1' }),
    cupGame('stand-in', { hadStandIn: true }),
    cupGame('cooperative', { fen: 'disabled' }),
    cupGame('guest', { black: person('eve') }),
    cupGame('first', { outcome: 'draw' }),
    cupGame('swapped', { white: person('bob'), black: person('alice') }),
    cupGame('second', { black: person('cat') }),
  ];
  const current = cupGame('third', {
    white: person('bob'),
    black: person('cat'),
    outcome: 'black wins on time',
  });
  const final = tournamentResults(cup, { history, current }, gameId);
  expect(final.finished).toBe(true);
  expect(final.fixtures.map((f) => f.game?.id)).toEqual([
    'first',
    'second',
    'third',
  ]);
  expect(final.players.map((p) => [p.person, p.points, p.rank])).toEqual([
    ['alice', 4, 1],
    ['cat', 3, 2],
    ['bob', 1, 3],
  ]);
  const early = tournamentResults(
    { ...cup, limit: history.length },
    { history, current },
    gameId
  );
  expect(early.finished).toBe(false);
  expect(early.fixtures[2]?.game).toBeNull();
  expect(early.players.map((p) => p.points)).toEqual([4, 1, 0]);
  expect(
    tournamentResults(
      { ...cup, first: null },
      { history, current },
      gameId
    ).players.every((p) => !p.results.length)
  ).toBe(true);
});
test.each([
  [2, 15, 5],
  [3, 20, 10],
  [4, 15, 10],
])(
  'each group of %i has one fixture and equal participation',
  (seats, count, appearances) => {
    const players = ['a', 'b', 'c', 'd', 'e', 'f'];
    const result = tournamentResults(
      { ...cup, players, seats },
      { history: [], current: null },
      gameId
    );
    expect(
      new Set(result.fixtures.map((f) => [...f.people].sort().join(','))).size
    ).toBe(count);
    for (const p of players)
      expect(result.fixtures.filter((f) => f.people.includes(p))).toHaveLength(
        appearances
      );
    expect(result.players.every((p) => p.rank === 1)).toBe(true);
  }
);
test('four-player shared wins score once for each of the winning players', () => {
  const race = cupGame('final', {
    sides: ['white', 'black', 'red', 'blue'],
    red: person('cat'),
    blue: person('dan'),
    outcome: 'white and red win by score',
  });
  const event = {
    ...cup,
    first: 0,
    seats: 4,
    players: [...cup.players, 'dan'],
  };
  const result = tournamentResults(
    event,
    {
      history: [race],
      current: cupGame('repeat', { ...race, outcome: 'draw' }),
    },
    gameId
  );
  expect(result.finished).toBe(true);
  expect(result.players.map((p) => [p.person, p.points, p.rank])).toEqual([
    ['alice', 2, 1],
    ['cat', 2, 1],
    ['bob', 0, 3],
    ['dan', 0, 3],
  ]);
});

test.each([2, 3, 4, 5, 6])(
  'balanced seat assignments for every group size across %i entrants',
  (count) => {
    const players = ['alice', 'bob', 'cat', 'dan', 'e', 'f'].slice(0, count);
    for (const seats of [2, 3, 4]) {
      if (seats > count) continue;
      const { fixtures } = tournamentResults(
        { ...cup, players, seats },
        { history: [], current: null },
        gameId
      );
      for (const person of players) {
        const eachSeat = Array.from(
          { length: seats },
          (_, i) =>
            fixtures.filter((match) => match.people[i] === person).length
        );
        expect(
          Math.max(...eachSeat) - Math.min(...eachSeat)
        ).toBeLessThanOrEqual(1);
      }
    }
  }
);
