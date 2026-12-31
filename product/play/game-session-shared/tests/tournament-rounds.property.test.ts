import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { assertProperty } from '@platform/property-shared/assert-property';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import fc from 'fast-check';
import { tournamentResults } from '../src/competition-results';
import { type GameSession, newGameSession } from '../src/game-session-state';
import type { Tournament } from '../src/space-tournament';

const roster = ['e', 'b', 'd', 'a', 'c', 'g', 'f', 'h'];
const events = fc.constantFrom(2, 3, 4).chain((seats) =>
  fc.boolean().chain((swiss) =>
    fc
      .shuffledSubarray(roster, {
        minLength: swiss ? 2 * seats : seats,
        maxLength: swiss ? 8 : 6,
      })
      .map((players) => ({
        id: 'cup',
        game: 'race',
        seats,
        players,
        first: 0,
        limit: null,
        createdAt: 0,
        ...(swiss ? { format: 'swiss' as const } : {}),
      }))
  )
);

function settle(people: string[], index: number, result: number) {
  const game = newGameSession({
    id: String(index),
    creator: present(people[0], 'first player'),
    position: 'race',
    sides: GAME_SIDES.slice(0, people.length),
  });
  for (const [i, side] of game.sides.entries())
    game[side] = { kind: 'person', person: present(people[i], 'player') };
  const shared = result === 2 && people.length > 2;
  const outcome =
    result === 0
      ? 'draw'
      : shared
        ? 'white and black win by score'
        : 'white wins on time';
  const points = people.map((_, i) =>
    result === 0 ? 1 : shared ? (i < 2 ? 2 : 0) : i === 0 ? 3 : 0
  );
  return {
    points,
    game: {
      ...game,
      outcome,
      startedAt: 1,
      endedAt: 2,
      tournamentId: 'cup',
      status: 'completed' as const,
    },
  };
}

function checkScores(entry: Tournament, results: number[]) {
  const history: GameSession[] = [];
  const scores = () =>
    tournamentResults(entry, { history, current: null }, (fen) => fen);
  const expected = new Map(entry.players.map((p) => [p, 0]));
  const add = (p: string, n: number) =>
    expected.set(p, present(expected.get(p), 'entrant') + n);
  const seen = new Set<string>();
  let table = scores();
  for (let round = 1; round <= table.roundCount; round++) {
    expect(table.round).toBe(round);
    const fixtures = table.fixtures.filter(
      (f) => !f.game && (f.round ?? round) === round
    );
    const playing = fixtures.flatMap((f) => f.people);
    expect([...playing, ...table.byes].sort()).toEqual(
      entry.players.toSorted()
    );
    expect(table.byes).toHaveLength(entry.players.length % entry.seats);
    if (entry.format === 'swiss') for (const p of table.byes) add(p, 3);
    for (const { people } of fixtures) {
      expect(people).toHaveLength(entry.seats);
      const key = people.toSorted().join();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      const { points, game } = settle(
        people,
        history.length,
        results[history.length] ?? 0
      );
      for (const [i, person] of people.entries())
        add(person, present(points[i], 'award'));
      history.push(game);
    }
    table = scores();
  }
  expect(table.finished).toBe(true);
  if (!entry.format) {
    let count = 1;
    for (let i = 1; i <= entry.seats; i++)
      count = (count * (entry.players.length - i + 1)) / i;
    expect(seen.size).toBe(count);
  }
  for (const { person, points, rank } of table.players) {
    expect(points).toBe(present(expected.get(person), 'expected score'));
    expect(rank).toBe(
      1 + [...expected.values()].filter((n) => n > points).length
    );
  }
  expect(scores()).toEqual(table);
}

test('Swiss and round robin partition each round and rank settled scores with ties', () => {
  assertProperty(
    'disjoint tables, explicit byes and shared ranks',
    fc.property(
      events,
      fc.array(fc.integer({ min: 0, max: 2 }), {
        minLength: 20,
        maxLength: 20,
      }),
      checkScores
    ),
    { numRuns: 120 }
  );
});

test('withdrawing between games never rewrites a result or pairs the player again', () => {
  assertProperty(
    'withdrawal preserves the played prefix',
    fc.property(events, fc.nat(19), fc.nat(7), (entry, at, seat) => {
      const history: GameSession[] = [];
      const scores = (event: Tournament) =>
        tournamentResults(event, { history, current: null }, (fen) => fen);
      const played = at % scores(entry).total;
      for (let i = 0; i < played; i++) {
        const next = present(
          scores(entry).fixtures.find((f) => !f.game),
          'next table'
        );
        history.push(settle(next.people, i, i % 3).game);
      }
      const before = scores(entry);
      expect(before.finished).toBe(false);
      const person = present(
        entry.players[seat % entry.players.length],
        'withdrawing player'
      );
      const left = {
        ...entry,
        withdrawals: [{ person, first: history.length }],
      };
      const after = scores(left);
      for (const row of before.players) {
        const retained = present(
          after.players.find((p) => p.person === row.person),
          'retained player'
        );
        expect(retained.results).toEqual(row.results);
        expect(retained.points).toBeGreaterThanOrEqual(row.points);
        if (row.person === person) expect(retained.points).toBe(row.points);
      }
      for (const f of after.fixtures)
        if (!f.game) expect(f.people).not.toContain(person);
      expect(scores({ ...left, limit: history.length })).toEqual(after);
      let current = after;
      for (let i = 0; i < 20; i++) {
        if (current.finished) break;
        const next = present(
          current.fixtures.find((f) => !f.game),
          'playable table until finished'
        );
        expect(next.people).not.toContain(person);
        history.push(settle(next.people, history.length, 1).game);
        current = scores(left);
      }
      expect(current.finished).toBe(true);
      expect(current.players.find((p) => p.person === person)?.points).toBe(
        before.players.find((p) => p.person === person)?.points
      );
    }),
    { numRuns: 60 }
  );
});
