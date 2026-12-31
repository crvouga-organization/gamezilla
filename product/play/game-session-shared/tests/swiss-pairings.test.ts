import { expect, test } from 'bun:test';
import {
  remainingSwissPairings,
  type SwissRound,
  swissPairings,
} from '../src/swiss-pairings';

const roster = [...'ABCDEFGH'];

function scored(values: number[]) {
  return new Map(roster.map((player, i) => [player, values[i] ?? 0]));
}

function checkRounds(seats: number, count: number) {
  const players = roster.slice(0, count);
  const rounds: SwissRound[] = [];
  const tables = new Set<string>();
  const byes = new Set<string>();
  const points = new Map<string, number>();
  for (let i = 0; i < 3; i++) {
    const round = swissPairings(players, seats, rounds, points);
    expect(swissPairings(players, seats, rounds, points)).toEqual(round);
    expect([...round.groups.flat(), ...round.byes].sort()).toEqual(players);
    expect(round.byes).toHaveLength(count % seats);
    for (const group of round.groups) {
      expect(group).toHaveLength(seats);
      const key = [...group].sort().join('');
      expect(tables.has(key)).toBe(false);
      tables.add(key);
      for (const [index, p] of group.entries())
        points.set(p, (points.get(p) ?? 0) + (index === i % seats ? 3 : 0));
    }
    for (const player of round.byes) {
      expect(byes.has(player)).toBe(false);
      byes.add(player);
      points.set(player, (points.get(player) ?? 0) + 3);
    }
    rounds.push(round);
  }
  expect(() => swissPairings(players, seats, rounds, points)).toThrow();
}

test.each([2, 3, 4])(
  'each roster has three complete rounds without repeating a table or bye at %i seats',
  (seats) => {
    for (let size = seats * 2; size <= 8; size++) checkRounds(seats, size);
  }
);

test('registration order resolves ties independently of names and score map order', () => {
  const players = ['Z', 'D', 'B', 'A', 'C'];
  const points = new Map([...players].reverse().map((p) => [p, 0]));
  expect(swissPairings(players, 2, [], points)).toEqual({
    groups: [
      ['Z', 'D'],
      ['B', 'A'],
    ],
    byes: ['C'],
  });
});

test('prior byes take precedence over scores and lowest scores over opponent balance', () => {
  const first = swissPairings(roster, 3, [], new Map());
  expect(first.byes).toEqual(['G', 'H']);
  const scores = scored([0, 0, 3, 3, 3, 3, 3, 3]);
  const second = swissPairings(roster, 3, [first], scores);
  expect(second.byes).toEqual(['A', 'B']);
  const third = swissPairings(
    roster,
    3,
    [first, second],
    scored([3, 3, 4, 4, 6, 6, 3, 3])
  );
  expect(third.byes).toEqual(['C', 'D']);
});

test('a four-player table splits both prior tables evenly even if that costs a closer score match', () => {
  const first = swissPairings(roster, 4, [], new Map());
  const scores = scored([3, 3, 3, 0, 3, 0, 0, 0]);
  const next = swissPairings(roster, 4, [first], scores);
  for (const table of next.groups) {
    for (const previous of first.groups) {
      expect(table.filter((player) => previous.includes(player))).toHaveLength(
        2
      );
      expect(table.every((player, i) => previous[i] !== player)).toBe(true);
    }
  }
});

test('equal scores outrank changing seats when the two cannot both be satisfied', () => {
  const four = roster.slice(0, 4);
  const first = swissPairings(four, 2, [], new Map());
  const next = swissPairings(four, 2, [first], scored([3, 0, 3, 0]));
  expect(next.groups.map((group) => [...group].sort())).toEqual([
    ['A', 'C'],
    ['B', 'D'],
  ]);
  const tied = swissPairings(four, 2, [first], scored([1, 1, 1, 1]));
  expect(tied.groups).toEqual([
    ['D', 'A'],
    ['B', 'C'],
  ]);
});

test('invalid rosters are rejected before enumerating possible tables', () => {
  for (const seats of [0, 1, 2.5, 5])
    expect(() => swissPairings(roster, seats, [], new Map())).toThrow();
  for (const players of [
    ['A', 'B', 'C'],
    ['A', 'B', 'C', 'C'],
    [...roster, 'I'],
  ])
    expect(() => swissPairings(players, 2, [], new Map())).toThrow();
});

test('a Swiss tournament must start with two tables but can continue with one after a departure', () => {
  const players = ['A', 'B', 'C'];
  const rounds = [
    {
      groups: [
        ['A', 'B'],
        ['C', 'D'],
      ],
      byes: [],
    },
  ];
  const points = new Map([
    ['A', 3],
    ['B', 0],
    ['C', 3],
  ]);
  expect(() => swissPairings(players, 2, [], points)).toThrow(RangeError);
  const next = remainingSwissPairings(players, 2, rounds, points);
  expect(next?.groups.map((group) => group.toSorted())).toEqual([['A', 'C']]);
  expect(next?.byes).toEqual(['B']);
  expect(remainingSwissPairings(['A', 'B'], 2, rounds, points)).toBeNull();
  expect(remainingSwissPairings(['A'], 2, rounds, points)).toBeNull();
});
